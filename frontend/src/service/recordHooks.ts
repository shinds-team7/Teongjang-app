import { useCallback } from "react";
import { getAnalysis, getCategories, getPeriodInsights, getPlans, getTransaction, getTransactions, type Dates, type TransactionFilter } from "./recordQueries";
import type { Kind } from "./types";
import { useLoadedResource } from "./ui";

export function useCategories(type: Kind | null) {
  const load = useCallback(() => getCategories(type!), [type]);
  return useLoadedResource(type && "categories:" + type, load);
}

export function useTransaction(id: string | undefined) {
  const load = useCallback(() => getTransaction(id && /^\d+$/.test(id) ? Number(id) : NaN), [id]);
  return useLoadedResource(id ? "transaction:" + id : null, load);
}

export function useTransactions(filter: TransactionFilter | null) {
  const { from, to, type, categoryId } = filter ?? {};
  const load = useCallback(() => getTransactions({ from: from!, to: to!, type, categoryId }), [from, to, type, categoryId]);
  return useLoadedResource(filter && JSON.stringify(["transactions", from, to, type, categoryId]), load);
}

export function usePlans(range: Dates | null) {
  const { from, to } = range ?? {};
  const load = useCallback(() => getPlans({ from: from!, to: to! }), [from, to]);
  return useLoadedResource(range && "plans:" + from + ":" + to, load);
}

export function useAnalysis(range: Dates | null) {
  const { from, to } = range ?? {};
  const load = useCallback(() => getAnalysis({ from: from!, to: to! }), [from, to]);
  return useLoadedResource(range && "analysis:" + from + ":" + to, load);
}

export function usePeriodInsights(range: Dates | null) {
  const { from, to } = range ?? {};
  const load = useCallback(() => getPeriodInsights({ from: from!, to: to! }), [from, to]);
  return useLoadedResource(range && "insights:" + from + ":" + to, load);
}
