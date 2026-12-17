import { normalizeTitle } from "../receiptImport/review";

type Item = { type: string; amount: number; title: string; occurredAt: string };
type Draft = { amount: number; title: string; occurredAt: string };

/** 결제 알림 자동 기록과 같은 기준: 같은 금액이 3분 안이면 알림·문자가 같은 결제일 가능성이 크다 */
export const SAME_PAYMENT_MS = 180000;

const seoulDay = (ms: number) => new Date(ms + 9 * 3600000).toISOString().slice(0, 10);

/** 공유한 승인 문자와 비교하려고 불러올 날짜 범위(한국 날짜, 자정 앞뒤 3분 포함) */
export function sharedLookupRange(occurredAt: string) {
  const at = Date.parse(occurredAt);
  return { from: seoulDay(at - SAME_PAYMENT_MS), to: seoulDay(at + SAME_PAYMENT_MS) };
}

/**
 * 공유한 승인 문자와 같은 결제로 보이는 기존 지출. 같은 금액이 3분 안에 있거나(알림·문자 제목이 달라도),
 * 같은 날 같은 가맹점이면 의심한다. 같은 금액을 연달아 결제했을 수도 있어 저장을 막지는 않는다.
 */
export function similarExpense<T extends Item>(items: readonly T[], draft: Draft): T | undefined {
  const at = Date.parse(draft.occurredAt);
  const same = items.filter(t => t.type === "EXPENSE" && t.amount === draft.amount);
  const name = normalizeTitle(draft.title);
  return same.find(t => Math.abs(Date.parse(t.occurredAt) - at) < SAME_PAYMENT_MS) ??
    same.find(t => name.length > 0 && seoulDay(Date.parse(t.occurredAt)) === seoulDay(at) &&
      normalizeTitle(t.title) === name);
}
