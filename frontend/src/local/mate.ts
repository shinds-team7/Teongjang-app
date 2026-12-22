// Read-only ledger queries for the AI 메이트. The model never sees the ledger: the app runs one of these
// allowed queries for the period/category the user asked about and shows the numbers itself.
// Nothing here writes. Amounts are whole won, like the rest of the ledger.
import { addDays, dateOf, startOf, type LocalDate } from "./time";
import { C, type CategoryRow, type TxRow } from "./ledger";
import type { Store } from "./store";

export type Period = { from: LocalDate; to: LocalDate };

const inPeriod = (p: Period) => {
  const from = startOf(p.from);
  const to = startOf(addDays(p.to, 1));
  return (t: TxRow) => t.occurredAt >= from && t.occurredAt < to;
};

const titleKey = (title: string) => title.trim().replace(/\s+/g, "").toLowerCase();

export type CategoryTotal = { categoryId: number; name: string; amount: number; count: number };
export type Spending = { from: LocalDate; to: LocalDate; total: number; count: number; byCategory: CategoryTotal[] };

/** Expenses in the period by category, largest first. Fixed-cost auto records are left out unless asked. */
export function spending(s: Store, p: Period, opts: { categoryId?: number; includeFixed?: boolean } = {}): Spending {
  const names = new Map(s.all<CategoryRow>(C.categories).map((c) => [c.id, c.name]));
  const by = new Map<number, CategoryTotal>();
  let total = 0;
  let count = 0;
  const within = inPeriod(p);
  s.scan<TxRow>(C.transactions, (t) => {
    if (t.type !== "EXPENSE" || !within(t) || (t.fromFixed && !opts.includeFixed)) return;
    if (opts.categoryId !== undefined && t.categoryId !== opts.categoryId) return;
    const row = by.get(t.categoryId) ?? { categoryId: t.categoryId, name: names.get(t.categoryId) ?? "기타", amount: 0, count: 0 };
    row.amount += t.amount;
    row.count++;
    by.set(t.categoryId, row);
    total += t.amount;
    count++;
  });
  const byCategory = [...by.values()].sort((a, b) => b.amount - a.amount || a.categoryId - b.categoryId);
  return { from: p.from, to: p.to, total, count, byCategory };
}

export type Merchant = { title: string; amount: number; count: number };

/** Places paid most often (same title, spaces and case ignored). Ties: larger total first. */
export function merchants(s: Store, p: Period, limit = 3, order: "amount" | "count" = "count"): Merchant[] {
  const by = new Map<string, Merchant>();
  const within = inPeriod(p);
  s.scan<TxRow>(C.transactions, (t) => {
    if (t.type !== "EXPENSE" || t.fromFixed || !within(t)) return;
    const key = titleKey(t.title);
    if (!key) return;
    const row = by.get(key) ?? { title: t.title.trim(), amount: 0, count: 0 };
    row.amount += t.amount;
    row.count++;
    by.set(key, row);
  });
  return [...by.values()].sort((a, b) => order === "amount"
    ? b.amount - a.amount || b.count - a.count
    : b.count - a.count || b.amount - a.amount).slice(0, limit);
}

export type Days = {
  /** Expense total per date (fixed-cost auto records left out), only dates that have one. */
  spent: { date: LocalDate; amount: number }[];
  /** Days in the period with no transaction recorded at all. Not "no-spend" days: nothing was entered. */
  noRecord: number;
  /** Days with some record but no expense (only income). */
  recordedNoExpense: number;
  days: number;
};

export function days(s: Store, p: Period): Days {
  const spent = new Map<LocalDate, number>();
  const recorded = new Set<LocalDate>();
  const within = inPeriod(p);
  s.scan<TxRow>(C.transactions, (t) => {
    if (!within(t)) return;
    const d = dateOf(t.occurredAt);
    recorded.add(d);
    if (t.type === "EXPENSE" && !t.fromFixed) spent.set(d, (spent.get(d) ?? 0) + t.amount);
  });
  let n = 0;
  let noRecord = 0;
  let recordedNoExpense = 0;
  for (let d = p.from; d <= p.to; d = addDays(d, 1)) {
    n++;
    if (!recorded.has(d)) noRecord++;
    else if (!spent.has(d)) recordedNoExpense++;
  }
  return {
    spent: [...spent].map(([date, amount]) => ({ date, amount })).sort((a, b) => b.amount - a.amount || a.date.localeCompare(b.date)),
    noRecord,
    recordedNoExpense,
    days: n,
  };
}

// ---- 예정 지출 금액 예측(policies §8, server ScheduleEstimator) ----

export const ESTIMATE_DAYS = 90;
export const ESTIMATE_MIN_SAMPLES = 3;

export type Estimate = { amount: number; samples: number; days: number } | null;

/**
 * The category's expenses in the last 90 days up to yesterday, summed per (Seoul) date; the median of
 * those day totals, rounded down to 100 won. Fewer than 3 days → no estimate (the mate asks the amount).
 */
export function estimate(s: Store, categoryId: number, today: LocalDate): Estimate {
  const p = { from: addDays(today, -ESTIMATE_DAYS), to: addDays(today, -1) };
  const within = inPeriod(p);
  const byDay = new Map<LocalDate, number>();
  s.scan<TxRow>(C.transactions, (t) => {
    if (t.type === "EXPENSE" && !t.fromFixed && t.categoryId === categoryId && within(t)) {
      const d = dateOf(t.occurredAt);
      byDay.set(d, (byDay.get(d) ?? 0) + t.amount);
    }
  });
  if (byDay.size < ESTIMATE_MIN_SAMPLES) return null;
  return { amount: round100(median([...byDay.values()])), samples: byDay.size, days: ESTIMATE_DAYS };
}

export function median(values: number[]) {
  const v = [...values].sort((a, b) => a - b);
  const n = v.length;
  return n % 2 === 1 ? v[(n - 1) / 2] : Math.floor((v[n / 2 - 1] + v[n / 2]) / 2);
}

/** 100원 단위 내림. 100원보다 작으면 그대로(0원 예정은 만들 수 없다). */
export function round100(amount: number) {
  const r = Math.floor(amount / 100) * 100;
  return r > 0 ? r : amount;
}

// ---- 기록 수정 대상 찾기 ----

export type TxRef = { id: number; type: "EXPENSE" | "INCOME"; title: string; amount: number; date: LocalDate; categoryId: number };

const ref = (t: TxRow): TxRef => ({ id: t.id, type: t.type, title: t.title, amount: t.amount, date: dateOf(t.occurredAt), categoryId: t.categoryId });

/** The transaction entered most recently on this device (not fixed-cost auto records). */
export function lastEntered(s: Store): TxRef | null {
  let last: TxRow | null = null;
  s.scan<TxRow>(C.transactions, (t) => {
    if (!t.fromFixed && (!last || t.createdAt > last.createdAt || (t.createdAt === last.createdAt && t.id > last.id))) last = t;
  });
  return last ? ref(last) : null;
}

/**
 * Candidates for "어제 커피 기록 4000원으로 바꿔줘": matches every given condition within the last 90 days.
 * The caller never picks one when there are several: it shows them to the user.
 */
export function findTransactions(
  s: Store,
  today: LocalDate,
  q: { type?: "EXPENSE" | "INCOME"; date?: LocalDate; amount?: number; title?: string },
  limit = 5,
): TxRef[] {
  const p = q.date ? { from: q.date, to: q.date } : { from: addDays(today, -89), to: today };
  const within = inPeriod(p);
  const wanted = q.title ? titleKey(q.title) : "";
  return s
    .where<TxRow>(C.transactions, (t) =>
      !t.fromFixed &&
      within(t) &&
      (!q.type || t.type === q.type) &&
      (q.amount === undefined || t.amount === q.amount) &&
      (!wanted || titleKey(t.title).includes(wanted)),
    )
    .sort((a, b) => b.occurredAt - a.occurredAt || b.id - a.id)
    .slice(0, limit)
    .map(ref);
}
