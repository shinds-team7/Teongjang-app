// Phone storage for the ledger: an encrypted SQLite file (SQLCipher) whose key lives in the OS secure store.
// The app refuses to write if encryption is unavailable or an existing database lost its key.
import { getRandomBytesAsync } from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { openDatabaseAsync, type SQLiteDatabase } from "expo-sqlite";
import type { Change, Persistence } from "./store";

const FILE = "ledger-v3.db";
const KEY_NAME = "flexable.ledger3.key";

export class EncryptionUnavailable extends Error {}

let opening: Promise<SQLiteDatabase> | undefined;

async function open() {
  const db = await openDatabaseAsync(FILE, { useNewConnection: true });
  try {
    const cipher = await db.getFirstAsync<{ cipher_version: string }>("PRAGMA cipher_version");
    if (!cipher?.cipher_version) throw new EncryptionUnavailable("Encryption unavailable");
    let key = await SecureStore.getItemAsync(KEY_NAME);
    if (!key) {
      // Never replace a missing key for an existing encrypted database.
      const state = await db.getFirstAsync<{ page_count: number }>("PRAGMA page_count");
      if (state?.page_count !== 0) throw new EncryptionUnavailable("Key missing");
      key = Array.from(await getRandomBytesAsync(32), (b) => b.toString(16).padStart(2, "0")).join("");
      await SecureStore.setItemAsync(KEY_NAME, key);
    }
    if (!/^[a-f0-9]{64}$/.test(key)) throw new EncryptionUnavailable("Invalid key");
    await db.execAsync("PRAGMA key = '" + key + "';");
    await db.execAsync(
      "CREATE TABLE IF NOT EXISTS rows (col TEXT NOT NULL, id TEXT NOT NULL, json TEXT NOT NULL, PRIMARY KEY (col, id));",
    );
    return db;
  } catch (error) {
    await db.closeAsync().catch(() => {});
    throw error;
  }
}

function database() {
  return (opening ??= open().catch((error) => {
    opening = undefined;
    throw error;
  }));
}

export const persistence: Persistence = {
  async load() {
    const rows = await (await database()).getAllAsync<{ col: string; id: string; json: string }>("SELECT col, id, json FROM rows");
    return rows.map((r) => ({ col: r.col, id: r.id, value: JSON.parse(r.json) }));
  },
  async save(changes: Change[]) {
    const db = await database();
    // Same keyed connection (an exclusive transaction would open a second, unkeyed one). Store.run already
    // serializes requests, so nothing else writes in between.
    // Not withTransactionAsync: on a full disk SQLite ends the transaction itself, and that helper's ROLLBACK then
    // fails and replaces the real error.
    try {
      await db.execAsync("BEGIN");
      for (const c of changes) {
        if (c.value === null) await db.runAsync("DELETE FROM rows WHERE col = ? AND id = ?", c.col, c.id);
        else await db.runAsync("INSERT OR REPLACE INTO rows (col, id, json) VALUES (?, ?, ?)", c.col, c.id, JSON.stringify(c.value));
      }
      await db.execAsync("COMMIT");
    } catch (error) {
      await db.execAsync("ROLLBACK").catch(() => {});
      throw error;
    }
  },
  async clear() {
    await (await database()).runAsync("DELETE FROM rows");
  },
};
