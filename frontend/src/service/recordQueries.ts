import { runLedger, runLedgerAfterDue, store } from "@/local";
import { periodInsights } from "@/local/insights";
import { runOperation } from "./api/client";
import type { Kind } from "./types";

export type Dates = { from: string; to: string };
export type TransactionFilter = Dates & { type?: Kind; categoryId?: number };

export function getCategories(type?: Kind) {
  const path = type ? "/categories?type=" + type : "/categories";
  return runOperation(path, {}, () => runLedger((ledger) => ledger.listCategories(type ?? null)));
}

export function getTransaction(id: number) {
  return runOperation("/transactions/" + id, {}, () => runLedger((ledger) => ledger.getTransaction(id)));
}

export function getTransactions({ from, to, type, categoryId }: TransactionFilter) {
  const path = `/transactions?from=${from}&to=${to}` +
    (type ? "&type=" + type : "") + (categoryId == null ? "" : "&categoryId=" + categoryId);
  return runOperation(path, {}, () => runLedgerAfterDue((ledger) =>
    ledger.listTransactions({ from, to, type, categoryId: categoryId?.toString() }),
  ));
}

export function getPlans({ from, to }: Dates) {
  return runOperation(`/scheduled-expenses?from=${from}&to=${to}`, {}, () =>
    runLedger((ledger) => ledger.listPlans({ from, to })),
  );
}

export function getAnalysis({ from, to }: Dates) {
  return runOperation(`/analysis/summary?from=${from}&to=${to}`, {}, () =>
    runLedgerAfterDue((ledger) => ledger.summary({ from, to })),
  );
}

/** 리포트의 기록·예산 일수와 저축·등급 변화. 기기 원장에서만 읽는다 */
export async function getPeriodInsights({ from, to }: Dates) {
  return { from, to, ...await store.run((s) => periodInsights(s, from, to)) };
}
