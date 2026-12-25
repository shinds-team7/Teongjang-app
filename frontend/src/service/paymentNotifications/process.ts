import { guessCategoryName } from "../receiptImport/guessCategory";
import { normalizeTitle } from "../receiptImport/review";
import { isAdNotice, isPaymentMessage, isWallet, paymentSourceName, parsePaymentNotice } from "./sources";
import type { PaymentNotice } from "./native";

export type PaymentBody = {
  type: "EXPENSE";
  title: string;
  amount: number;
  categoryId: number;
  occurredAt: string;
  memo: string;
};
type Existing = {
  id?: number;
  memo?: string | null;
  type: string;
  title: string;
  amount: number;
  occurredAt: string;
};
export type ImportDependencies = {
  recentExpenses?(from: string, to: string): Promise<Existing[]>;
  review?: boolean;
  current(): boolean;
  /** 가맹점 이름으로 고른 지출 카테고리 ID(`pickExpenseCategory`). 없으면 null */
  category(title: string): Promise<number | null>;
  existing(date: string): Promise<Existing[]>;
  prepare(id: string, body: PaymentBody): Promise<PaymentBody>;
  save(id: string, body: PaymentBody): Promise<void>;
  acknowledge(id: string): Promise<void>;
  /** Notices the server already rejected in this session, by id. Not resent until the app restarts. */
  rejected: Map<string, string>;
};
export type PaymentProblem = {
  refund?: { amount: number; matches: Existing[] };
  draft?: PaymentBody;
  duplicate?: { original: Existing; draft: PaymentBody };
  id: string;
  reason: string;
  postedAt: number;
  /** 읽지 못한 알림의 원문(기기 안에서만). 확인 목록에서 가려서 공유해 파서를 고칠 때 쓴다 */
  notice?: PaymentNotice;
};

/**
 * 가맹점 이름으로 추정한 카테고리(guessCategory.ts)와 이름이 같은 내 지출 카테고리, 없으면 기본 '기타'.
 * 둘 다 없으면 null(아무 카테고리나 고르지 않는다).
 */
export function pickExpenseCategory(
  categories: { id: number; name: string; isDefault: boolean }[],
  title: string,
) {
  const guess = guessCategoryName(title, "EXPENSE");
  return (
    categories.find((c) => c.name === guess)?.id ??
    categories.find((c) => c.isDefault && c.name === "기타")?.id ??
    null
  );
}

/** The native id is a 64-char SHA-256 hex digest, exactly the server's Idempotency-Key limit (64). Send it as is, never prefixed. */
export const paymentIdempotencyKey = (id: string) => id;

/** Rejections that resending the same body can never fix (e.g. the fixed category was deleted). Anything else stops the run and retries later. */
export function rejectionReason(error: unknown) {
  const { code, message } = (error ?? {}) as {
    code?: unknown;
    message?: unknown;
  };
  if (code !== "VALIDATION_FAILED" && code !== "NOT_FOUND") return undefined;
  return `자동 기록하지 못했어요${typeof message === "string" && message ? `(${message})` : ""}`;
}

// A reversal never writes to the ledger. Only show candidates with an explicit merchant match.
async function refundCandidates(notice: PaymentNotice, deps: ImportDependencies) {
  if (!deps.recentExpenses) return;
  const text = notice.title + "\n" + notice.body;
  if (!/취소|환불/.test(text) || /거절|실패|해외|예정|인증|광고/.test(text)) return;
  const amounts = [...text.matchAll(/([\d,]+)\s*원/g)].filter(m =>
    !/(누적|한도|잔액)(금액|액)?\s*[:：]?\s*$/.test(text.slice(0, m.index)));
  if (amounts.length !== 1) return;
  const amount = Number(amounts[0][1].replace(/,/g, ""));
  if (!Number.isSafeInteger(amount) || amount <= 0) return;
  const day = (ago: number) => new Date(notice.postedAt + 9 * 3600000 - ago * 86400000)
    .toISOString().slice(0, 10);
  const rows = await deps.recentExpenses(day(29), day(0));
  const matches = rows.filter(row => row.type === "EXPENSE" && row.amount >= amount &&
    Date.parse(row.occurredAt) <= notice.postedAt &&
    normalizeTitle(row.title).length >= 2 && normalizeTitle(text).includes(normalizeTitle(row.title)));
  return { amount, matches };
}

// Each pass belongs to one session. Never reuse a result on a later refresh or after a logout.
function forThisPass(deps: ImportDependencies): ImportDependencies {
  const queries = new Map<string, Promise<Existing[]>>();
  const lookup = (key: string, request: () => Promise<Existing[]>) => {
    let result = queries.get(key);
    if (!result) {
      result = request();
      queries.set(key, result);
    }
    return result;
  };
  const recent = deps.recentExpenses;
  return {
    ...deps,
    existing: date => lookup(date, () => deps.existing(date)),
    recentExpenses: recent && ((from, to) => lookup(from + "/" + to, () => recent(from, to))),
  };
}

/** Persist the exact request BEFORE sending it. Retried requests keep the same body and idempotency key. */
export async function importPaymentNotices(
  notices: PaymentNotice[],
  dependencies: ImportDependencies,
) {
  const deps = forThisPass(dependencies);
  const problems: PaymentProblem[] = [];
  const candidates: Existing[] = [];
  let saved = 0;
  // Save confirmed/retried bodies first so earlier SMS or push notices also
  // compare against them. Keep arrival order within each group.
  const ordered = [...notices.filter(n => n.prepared), ...notices.filter(n => !n.prepared)];
  for (const notice of ordered) {
    if (!deps.current()) break;
    // Clear explicitly labelled ads left in the queue by older native builds.
    if (!notice.prepared && (isAdNotice(notice) || /[(（]\s*광고\s*[)）]/.test(notice.title + "\n" + notice.body))) {
      await deps.acknowledge(notice.id);
      continue;
    }
    const rejected = deps.rejected.get(notice.id);
    if (rejected) {
      problems.push({
        id: notice.id,
        postedAt: notice.postedAt,
        reason: rejected,
      });
      continue;
    }
    let body: PaymentBody;
    if (notice.prepared) body = JSON.parse(notice.prepared) as PaymentBody;
    else {
      const parsed = parsePaymentNotice(notice);
      if (!parsed.approval) {
        const refund = await refundCandidates(notice, deps).catch(() => undefined);
        if (!deps.current()) break;
        problems.push({
          ...(refund && { refund }),
          id: notice.id,
          reason: paymentSourceName(notice) + " · " + parsed.reason,
          postedAt: notice.postedAt,
          notice: isPaymentMessage(notice) || isWallet(notice) ? undefined : notice,
        });
        continue;
      }
      const approval = parsed.approval;
      const categoryId = await deps.category(approval.title);
      if (!deps.current()) break;
      if (!categoryId) {
        problems.push({
          id: notice.id,
          postedAt: notice.postedAt,
          reason: "지출의 기본 기타 카테고리를 확인해 주세요",
        });
        continue;
      }
      const date = approval.occurredAt.slice(0, 10);
      const existing = [...await deps.existing(date)];
      // A push and its SMS can straddle midnight in Seoul.
      const time = Date.parse(approval.occurredAt);
      for (const delta of [-179999, 179999]) {
        const neighbor = new Date(time + delta + 9 * 3600000).toISOString().slice(0, 10);
        if (neighbor !== date && deps.current()) existing.push(...await deps.existing(neighbor));
      }
      if (!deps.current()) break;
      const draft: PaymentBody = {
        ...approval,
        type: "EXPENSE",
        categoryId,
        memo: `${paymentSourceName(notice)} 결제 알림에서 자동 기록`,
      };
      const original = [...existing, ...candidates].find(
          (item) =>
            item.type === "EXPENSE" &&
            item.amount === approval.amount &&
            (normalizeTitle(item.title) === normalizeTitle(approval.title) ||
              isPaymentMessage(notice) || item.memo?.endsWith(" 결제 알림에서 자동 기록") ||
              item.memo === "결제 문자에서 가져옴" || candidates.includes(item)) &&
            Math.abs(
              Date.parse(item.occurredAt) - Date.parse(approval.occurredAt),
            ) < 180000,
        );
      if (original) {
        problems.push({
          id: notice.id,
          duplicate: { original, draft },
          postedAt: notice.postedAt,
          reason:
            "비슷한 시각에 같은 금액의 거래가 있어요. 중복인지 확인해 주세요",
        });
        continue;
      }
      if (deps.review || isWallet(notice)) {
        candidates.push(draft);
        problems.push({ id: notice.id, postedAt: notice.postedAt, draft,
          reason: `${paymentSourceName(notice)} · ${approval.title} · ${approval.amount.toLocaleString("ko-KR")}원` });
        continue;
      }
      body = await deps.prepare(notice.id, draft);
    }
    if (!deps.current()) break;
    try {
      await deps.save(notice.id, body);
    } catch (error) {
      // One permanently rejected notice must not block every later one. It stays queued (not acknowledged) for the user to exclude.
      const reason = rejectionReason(error);
      if (!reason) throw error;
      deps.rejected.set(notice.id, reason);
      problems.push({ id: notice.id, postedAt: notice.postedAt, reason });
      continue;
    }
    if (!deps.current()) break;
    await deps.acknowledge(notice.id);
    candidates.push(body);
    saved++;
  }
  return { saved, problems };
}
