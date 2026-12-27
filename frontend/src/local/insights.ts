import { characterScore, keptBudget } from "./budget";
import { addDays, dateOf } from "./time";
import { C, type CoinRow, type DailyBudgetRow, type SeedAdditionRow, type SeedEntryRow, type TxRow } from "./ledger";
import type { Store } from "./store";

export function periodInsights(s: Store, start: string, end: string) {
  const budgets = s.all<DailyBudgetRow>(C.dailyBudgets).sort((a,b) => a.date.localeCompare(b.date))
    .map(b => [b.date, b.dailyBudget] as [string, number]);
  const spent = new Map<string, number>();
  const recorded = new Set<string>();
  const weekdays = Array<number>(7).fill(0);
  s.scan<TxRow>(C.transactions, (tx) => {
    const date = dateOf(tx.occurredAt);
    recorded.add(date);
    if (tx.type !== "EXPENSE") return;
    if (!tx.fromFixed) spent.set(date, (spent.get(date) ?? 0) + tx.amount);
    if (date >= start && date <= end) weekdays[new Date(date + "T00:00:00Z").getUTCDay()] += tx.amount;
  });
  const attended = new Set(s.all<CoinRow>(C.coins).filter(c => c.reason === "ATTENDANCE").map(c => c.refKey));
  const score = (date: string) => characterScore(budgets, spent, attended, date).points;
  let kept = 0, over = 0, missing = 0, unset = 0;
  for (let d = start; d <= end; d = addDays(d, 1)) {
    if (!recorded.has(d)) missing++;
    else if (!budgets.length || budgets[0][0] > d) unset++;
    else if (keptBudget(budgets, spent, d)) kept++;
    else over++;
  }
  const savings = [...s.all<SeedEntryRow>(C.seedEntries), ...s.all<SeedAdditionRow>(C.seedAdditions)]
    .filter(row => !("adjustment" in row && row.adjustment) && dateOf(row.createdAt) >= start && dateOf(row.createdAt) <= end)
    .reduce((sum, row) => sum + row.amount, 0);
  const max = Math.max(...weekdays);
  return { kept, over, missing, unset, savings, growth: score(end) - score(start),
    top: max ? weekdays.flatMap((v,i) => v === max ? ["일월화수목금토"[i] + "요일"] : []).join("·") : "" };
}

/** Use only an exact merchant match from prior device records, never a removed category. */
export function merchantCategory(s: Store, title: string) {
  const key = (v: string) => v.trim().replace(/\s+/g, "").toLowerCase();
  const wanted = key(title);
  if (!wanted) return;
  return recentExpenseCategory(s, row => key(row.title) === wanted);
}

export function recentExpenseCategory(s: Store, matches: (row: Readonly<TxRow>) => boolean = () => true) {
  let recent: { categoryId: number; updatedAt: number } | undefined;
  s.scan<TxRow>(C.transactions, (row) => {
    if (row.type === "EXPENSE" && !row.fromFixed && matches(row) &&
        (!recent || row.updatedAt >= recent.updatedAt)) recent = { categoryId: row.categoryId, updatedAt: row.updatedAt };
  });
  return recent?.categoryId;
}
