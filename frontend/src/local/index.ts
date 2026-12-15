// The app's single on-device ledger.
import { persistence } from "./persist";
import { createRouter, type LocalRequest } from "./router";
import { Store, type Change } from "./store";

export const store = new Store(persistence);
const router = createRouter(store);

export function localApi<T>(path: string, req: LocalRequest = {}): Promise<T> {
  return router.handle<T>(path, req);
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
export async function ledgerIsEmpty() {
  const rows = await store.snapshot();
  return !rows.some((r) => (r.col === "single" && r.id === "settings") || r.col === "transactions" || r.col === "plans");
}

export { LocalError } from "./errors";
export type { Change } from "./store";
