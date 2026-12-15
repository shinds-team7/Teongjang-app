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

export { LocalError } from "./errors";
export type { Change } from "./store";
