import type { Analysis } from "./types";

type Totals = Pick<Analysis, "expenseTotal" | "byCategory">;
const won = (amount: number) => Math.abs(amount).toLocaleString("ko-KR") + "원";

export type CategoryChange = { name: string; amount: number; before: number; change: number };

/** 분류 ID로 짝지은 금액 변화. 한 기간에만 있는 분류는 반대쪽을 0원으로 보고, 변화가 큰 순서로 준다. */
export function categoryChanges(current: Totals, previous: Totals): CategoryChange[] {
  const changes = new Map<number, { name: string; amount: number; before: number }>();
  for (const c of previous.byCategory) changes.set(c.categoryId, { name: c.name, amount: 0, before: c.amount });
  for (const c of current.byCategory) {
    changes.set(c.categoryId, { name: c.name, amount: c.amount, before: changes.get(c.categoryId)?.before ?? 0 });
  }
  return [...changes.values()]
    .map(c => ({ ...c, change: c.amount - c.before }))
    .filter(c => c.change !== 0)
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
}

// Form complete sentences from the same two snapshots as the chart. Never render generated text.
export function reportFacts(current: Totals, previous: Totals) {
  const delta = current.expenseTotal - previous.expenseTotal;
  const total = delta === 0 ? "두 기간의 총지출은 같아요."
    : `비교 기간보다 총지출이 ${won(delta)} ${delta > 0 ? "늘었어요" : "줄었어요"}.`;
  const facts = categoryChanges(current, previous)
    .slice(0, 3)
    .map(c => ({
      before: c.before, amount: c.amount,
      text: `${c.name} 지출은 ${won(c.before)}에서 ${won(c.amount)}으로 ${won(c.change)} ${c.change > 0 ? "늘었어요" : "줄었어요"}.`,
    }));
  return { total, delta, facts };
}

export function selectedFact(raw: string, count: number) {
  const answer = raw.trim();
  return /^[1-3]$/.test(answer) && Number(answer) <= count ? Number(answer) - 1 : undefined;
}
