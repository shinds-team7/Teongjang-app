import { runLedger } from "@/local";
import { runOperation } from "./api/client";

// Paths are only used for web fixtures and error reporting.
export function getBudgetSettings() {
  return runOperation("/budget/settings", {}, () => runLedger((ledger) => ledger.getSettings()));
}

export function getSeedMoney() {
  return runOperation("/budget/seed-money", {}, () => runLedger((ledger) => ledger.seedMoney()));
}

export function getDayWeights() {
  return runOperation("/budget/day-weights", {}, () =>
    runLedger((ledger) => {
      const result = ledger.dayWeights();
      // The presets share arrays with the calculator. Editors must own their copies.
      return {
        ...result,
        weights: [...result.weights],
        presets: result.presets.map(({ id, weights }) => ({ id, weights: weights && [...weights] })),
      };
    }),
  );
}
