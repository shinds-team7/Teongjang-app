import type { components } from "./api/schema";

export type MemberSnapshot = components["schemas"]["LedgerExport"];

function requireMatch(ok: boolean) {
  if (!ok) throw new Error("기록이 일치하지 않아 이전을 중단했어요. 기존 기록은 그대로예요.");
}

function add(a: number, b: number) {
  requireMatch(Number.isSafeInteger(a) && Number.isSafeInteger(b) && Number.isSafeInteger(a + b));
  return a + b;
}

// Check an authenticated response before staging. This does not authorize a cutover.
export function verifyMemberTotals(data: MemberSnapshot) {
  requireMatch(data.version === 1 && Number.isFinite(Date.parse(data.asOf)));
  const { transactions, plans, categories, savings, rewards, wallet, outfits, totals } = data;
  for (const rows of [transactions, plans, categories, rewards]) {
    const ids = rows.map(row => row.id);
    requireMatch(ids.every(Number.isSafeInteger) && new Set(ids).size === ids.length);
  }
  const keys = data.postings.map(p => p.postingKey);
  requireMatch(new Set(keys).size === keys.length);
  let income = 0, expense = 0;
  for (const row of transactions) {
    requireMatch(row.amount > 0 && (row.type === "INCOME" || row.type === "EXPENSE"));
    if (row.type === "INCOME") income = add(income, row.amount);
    else expense = add(expense, row.amount);
  }
  const saved = savings.reduce((sum, row) => add(sum, row.amount), add(0, data.settings.seedBase));
  const owned = outfits.items.filter(o => o.owned).map(o => o.id);
  requireMatch(new Set(owned).size === owned.length && owned.length === totals.ownedOutfitCount);
  requireMatch(wallet.balance === outfits.balance && wallet.equippedOutfitId === outfits.equippedOutfitId);
  requireMatch(wallet.equippedOutfitId == null || owned.includes(wallet.equippedOutfitId));
  requireMatch(transactions.length === totals.transactionCount && income === totals.income && expense === totals.expense);
  requireMatch(plans.length === totals.planCount && rewards.length === totals.rewardCount);
  requireMatch(savings.length === totals.savingsCount && saved === totals.savingsTotal);
}
