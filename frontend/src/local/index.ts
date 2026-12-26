// The app's single on-device ledger.
import { persistence } from "./persist";
import { bindRouter, type LocalRequest } from "./router";
import { Store, type Change } from "./store";
import { Ledger } from "./ledger";

export const store = new Store(persistence);
const ledger = new Ledger(store, Date.now);
const router = bindRouter(store, ledger);

export function runLedger<T>(operation: (ledger: Ledger) => T): Promise<T> {
  return store.run(() => operation(ledger));
}

// Includes due postings and the daily snapshot in one transaction.
export function loadTodayBudget() {
  return runLedger((book) => book.todayBudget());
}

export function localApi<T>(path: string, req: LocalRequest = {}): Promise<T> {
  return router.handle<T>(path, req);
}

/**
 * AI 메이트: runs one read-only query (src/local/mate.ts) or a budget simulation (Ledger.simulate)
 * inside the same serialized access as every request. Callers must not write through it.
 */
export function mateRead<T>(query: (s: Store, ledger: Ledger) => T): Promise<T> {
  return store.run((s) => query(s, ledger));
}

/** Every row of the ledger (for file backup). */
export function exportRows(): Promise<Change[]> {
  return store.snapshot();
}

/** Replaces the ledger with rows from a verified backup, as one step. */
export function importRows(rows: Change[]) {
  return store.replaceAll(rows);
}

/** True while nothing was set up or recorded on this device (a fresh install or after wiping). */
function emptyForMigration(s: Store) {
  return !s.get<{ recordsOnly?: boolean }>("single", "profile")?.recordsOnly && !s.get("single", "settings") && !s.all("transactions").length && !s.all("plans").length;
}

export function recordsOnly() {
  return store.run(s => !!s.get<{ recordsOnly?: boolean }>("single", "profile")?.recordsOnly);
}
export function beginRecords() {
  return store.run(s => {
    const profile = s.get<object>("single", "profile");
    if (!profile) throw new Error("No profile");
    s.put("single", "profile", { ...profile, recordsOnly: true });
  });
}

export function ledgerIsEmpty() {
  return store.run(emptyForMigration);
}

/** Recheck inside the same serialized write, after the network requests have finished. */
export function importLegacyRows(rows: Change[]) {
  return store.replaceAll(rows, emptyForMigration);
}

export { LocalError } from "./errors";
export type { Change } from "./store";
