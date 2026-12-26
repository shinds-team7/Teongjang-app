import { runLedger } from "@/local";
import type { Ledger } from "@/local/ledger";
import { runOperation } from "./api/client";
import type { BudgetSettings, DayPreset, SeedChoice } from "./types";

type SettingsInput = Pick<BudgetSettings, "balance" | "payday" | "incomeAmount"> & Partial<BudgetSettings>;
type IncomeChange = {
  payday: number;
  incomeAmount: number;
  expectedPayday: number;
  expectedIncomeAmount: number;
};
type Allocation = { preset: "CUSTOM"; weights: number[] } | { preset: Exclude<DayPreset, "CUSTOM"> };
type Saving = { cycleEnd: string; choice: SeedChoice; amount?: number };

// Screens refresh after saving. Keep mutable ledger results inside the transaction.
async function save(path: string, method: "PUT" | "PATCH" | "POST", body: object, apply: (ledger: Ledger) => void) {
  await runOperation(path, { method, body }, () => runLedger((ledger) => { apply(ledger); }));
}

export function saveBudgetSettings(body: SettingsInput) {
  return save("/budget/settings", "PUT", body, (ledger) => ledger.putSettings(body));
}

export function changeIncome(body: IncomeChange) {
  return save("/budget/settings/income", "PATCH", body, (ledger) => ledger.changeIncome(body));
}

export function saveDayWeights(body: Allocation) {
  return save("/budget/day-weights", "PUT", body, (ledger) => ledger.putDayWeights(body));
}

export function transferSeed(amount: number) {
  const body = { amount };
  return save("/budget/seed-money/transfers", "POST", body, (ledger) => ledger.transferSeed(body));
}

export function setSeedTotal(total: number) {
  const body = { total };
  return save("/budget/seed-money/total", "PUT", body, (ledger) => ledger.setSeedTotal(body));
}

export function confirmSeed(body: Saving) {
  return save("/budget/seed-money/entries", "POST", body, (ledger) => ledger.confirmSeed(body));
}
