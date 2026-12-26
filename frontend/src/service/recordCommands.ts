import { runLedger } from "@/local";
import { runOperation } from "./api/client";
import type { Kind } from "./types";

export type TransactionInput = {
  type: Kind;
  amount: number;
  title: string;
  categoryId: number;
  occurredAt?: string;
  memo?: string;
};
type PlanInput = Pick<TransactionInput, "amount" | "title" | "categoryId"> & { date: string };
type CategoryInput = { name: string; color: string; icon: string };

export function createTransaction(body: TransactionInput, key?: string) {
  return runOperation("/transactions", { method: "POST", body, key }, () =>
    runLedger((ledger) => ledger.createTransaction(body, key)));
}

export function updateTransaction(id: number, body: Partial<TransactionInput>) {
  return runOperation("/transactions/" + id, { method: "PATCH", body }, () =>
    runLedger((ledger) => ledger.updateTransaction(id, body)));
}

export function deleteTransaction(id: number) {
  return runOperation("/transactions/" + id, { method: "DELETE" }, () =>
    runLedger((ledger) => ledger.deleteTransaction(id)));
}

export function createPlan(body: PlanInput) {
  return runOperation("/scheduled-expenses", { method: "POST", body }, () =>
    runLedger((ledger) => ledger.createPlan(body)));
}

export function updatePlan(id: number, body: PlanInput) {
  return runOperation("/scheduled-expenses/" + id, { method: "PUT", body }, () =>
    runLedger((ledger) => ledger.updatePlan(id, body)));
}

export function deletePlan(id: number) {
  return runOperation("/scheduled-expenses/" + id, { method: "DELETE" }, () =>
    runLedger((ledger) => ledger.deletePlan(id)));
}

export function addCategory(body: CategoryInput & { type: Kind }) {
  return runOperation("/categories", { method: "POST", body }, () =>
    runLedger((ledger) => ledger.addCategory(body)));
}

export function updateCategory(id: number, body: CategoryInput) {
  return runOperation("/categories/" + id, { method: "PATCH", body }, () =>
    runLedger((ledger) => ledger.updateCategory(id, body)));
}

export function reorderCategories(body: { type: Kind; ids: number[] }) {
  return runOperation("/categories/order", { method: "PUT", body }, () =>
    runLedger((ledger) => ledger.reorderCategories(body)));
}

export function deleteCategory(id: number) {
  return runOperation("/categories/" + id, { method: "DELETE" }, () =>
    runLedger((ledger) => ledger.deleteCategory(id)));
}
