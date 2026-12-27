import type { C, CoinRow, DailyBudgetRow, TxRow } from "./ledger";
import type { Store } from "./store";
import { addDays, dateOf, dayStartOfInstant, startOf, type LocalDate } from "./time";

type Budget = [LocalDate, number];

function countsAsSpending(tx: Readonly<TxRow>) {
  return tx.type === "EXPENSE" && !tx.fromFixed;
}

// Build fresh inputs on every read: edits, restores and failed writes can change past days.
export function characterHistory(store: Store, cols: typeof C) {
  const budgets: Budget[] = [];
  store.scan<DailyBudgetRow>(cols.dailyBudgets, row => {
    budgets.push([row.date, row.dailyBudget]);
  });
  budgets.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  const spent = new Map<LocalDate, number>();
  const attended = new Set<LocalDate>();
  if (budgets.length) {
    const from = startOf(budgets[0][0]);
    // Aggregate by midnight first, so out-of-order transactions also need one date string per day.
    const totals = new Map<number, number>();
    store.scan<TxRow>(cols.transactions, tx => {
      if (tx.occurredAt < from || !countsAsSpending(tx)) return;
      const day = dayStartOfInstant(tx.occurredAt);
      totals.set(day, (totals.get(day) ?? 0) + tx.amount);
    });
    for (const [day, amount] of totals) spent.set(dateOf(day), amount);
    store.scan<CoinRow>(cols.coins, row => {
      if (row.reason === "ATTENDANCE") attended.add(row.refKey);
    });
  }
  return { budgets, spent, attended };
}

// The check-in bonus only needs the last applicable budget and this day's expenses.
export function budgetForDay(store: Store, cols: typeof C, day: LocalDate) {
  const budgets: Budget[] = [];
  const spent = new Map<LocalDate, number>();
  store.scan<DailyBudgetRow>(cols.dailyBudgets, row => {
    if (row.date <= day && (!budgets.length || row.date > budgets[0][0])) {
      budgets[0] = [row.date, row.dailyBudget];
    }
  });
  if (budgets.length) {
    const from = startOf(day);
    const until = startOf(addDays(day, 1));
    let total = 0;
    store.scan<TxRow>(cols.transactions, tx => {
      if (tx.occurredAt >= from && tx.occurredAt < until && countsAsSpending(tx)) {
        total += tx.amount;
      }
    });
    spent.set(day, total);
  }
  return { budgets, spent };
}
