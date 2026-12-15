import { getRandomBytesAsync } from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { openDatabaseAsync, type SQLiteDatabase } from "expo-sqlite";

const keyName = "flexable.ledger.key.v1";
let opening: Promise<SQLiteDatabase> | undefined;

async function open() {
  const db = await openDatabaseAsync("device-ledger.db", { useNewConnection: true });
  try {
    const cipher = await db.getFirstAsync<{ cipher_version: string }>("PRAGMA cipher_version");
    if (!cipher?.cipher_version) throw new Error("Encryption unavailable");
    let key = await SecureStore.getItemAsync(keyName);
    if (!key) {
      // Never replace a missing key for an existing encrypted database.
      const state = await db.getFirstAsync<{ page_count: number }>("PRAGMA page_count");
      if (state?.page_count !== 0) throw new Error("Key missing");
      key = Array.from(await getRandomBytesAsync(32), b => b.toString(16).padStart(2, "0")).join("");
      await SecureStore.setItemAsync(keyName, key);
    }
    if (!/^[a-f0-9]{64}$/.test(key)) throw new Error("Invalid key");
    await db.execAsync("PRAGMA key = '" + key + "';");
    await db.execAsync(`CREATE TABLE IF NOT EXISTS records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      title TEXT NOT NULL,
      amount INTEGER NOT NULL CHECK(amount BETWEEN 1 AND 999999999999),
      kind TEXT NOT NULL CHECK(kind IN ('EXPENSE','INCOME'))
    );
    CREATE TABLE IF NOT EXISTS methods (source TEXT PRIMARY KEY, method TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS received (notice TEXT PRIMARY KEY);
    CREATE INDEX IF NOT EXISTS records_by_day ON records(date,id);`);
    const fields = await db.getAllAsync<{name: string}>("PRAGMA table_info(records)");
    for (const column of ["method", "category", "memo", "occurredAt"]) {
      if (!fields.some(field => field.name === column))
        await db.runAsync("ALTER TABLE records ADD COLUMN " + column + " TEXT NOT NULL DEFAULT ''");
    }
    return db;
  } catch (error) {
    await db.closeAsync();
    throw error;
  }
}

function database() {
  return opening ??= open().catch(error => { opening = undefined; throw error; });
}

export const methods = ["", "현금", "체크카드", "신용카드", "간편결제"] as const;
export type RecordRow = { method?: string; category?: string; memo?: string; occurredAt?: string; id: number; date: string; title: string; amount: number; kind: "EXPENSE" | "INCOME" };

export async function readMonth(month: string) {
  return (await database()).getAllAsync<RecordRow>(
    "SELECT * FROM records WHERE date BETWEEN ? AND ? ORDER BY date DESC,id DESC", month + "-01", month + "-31");
}

export async function saveRecord(row: Omit<RecordRow, "id">, id?: number) {
  const db = await database();
  const args = [row.date, row.title, row.amount, row.kind, row.method ?? "", row.category ?? ""];
  if (id == null) await db.runAsync("INSERT INTO records(date,title,amount,kind,method,category) VALUES (?,?,?,?,?,?)", ...args);
  else if (!(await db.runAsync("UPDATE records SET occurredAt=CASE WHEN date=? THEN occurredAt ELSE '' END,date=?,title=?,amount=?,kind=?,method=?,category=? WHERE id=?", row.date, ...args, id)).changes)
    throw new Error("Missing record");
}

export async function removeRecord(id: number) {
  await (await database()).runAsync("DELETE FROM records WHERE id=?", id);
}

export async function allRecords() {
  return (await database()).getAllAsync<RecordRow>("SELECT * FROM records ORDER BY id");
}

// Keep the keyed connection. The UI blocks edits for the duration of the restore.
export async function restoreRecords(rows: RecordRow[]) {
  const db = await database();
  await db.withTransactionAsync(async () => {
    await db.runAsync("DELETE FROM records");
    for (const row of rows) {
      await db.runAsync("INSERT INTO records(id,date,title,amount,kind,method,category,memo,occurredAt) VALUES (?,?,?,?,?,?,?,?,?)",
        row.id, row.date, row.title, row.amount, row.kind, row.method ?? "", row.category ?? "", row.memo ?? "", row.occurredAt ?? "");
    }
    const check = await db.getAllAsync<RecordRow>("SELECT * FROM records ORDER BY id");
    const sorted = [...rows].sort((a, b) => a.id - b.id);
    if (check.length !== sorted.length || check.some((r, i) => {
      const e = sorted[i];
      return r.id !== e.id || r.date !== e.date || r.title !== e.title || r.amount !== e.amount || r.kind !== e.kind ||
        r.method !== (e.method ?? "") || r.category !== (e.category ?? "") ||
        r.memo !== (e.memo ?? "") || r.occurredAt !== (e.occurredAt ?? "");
    })) throw new Error("Restore mismatch");
  });
}

export async function recordPayment(notice: string, row: Omit<RecordRow, "id">, confirmed = false) {
  const db = await database();
  let result: "saved" | "duplicate" | "processed" = "processed";
  await db.withTransactionAsync(async () => {
    if (await db.getFirstAsync("SELECT 1 FROM received WHERE notice=?", notice)) return;
    if (!confirmed && await db.getFirstAsync(
      "SELECT 1 FROM records WHERE date=? AND amount=? AND kind='EXPENSE' LIMIT 1", row.date, row.amount)) {
      result = "duplicate";
      return;
    }
    await db.runAsync("INSERT INTO received(notice) VALUES (?)", notice);
    await db.runAsync("INSERT INTO records(date,title,amount,kind,method,category) VALUES (?,?,?,'EXPENSE',?,?)",
      row.date, row.title, row.amount, row.method ?? "", row.category ?? "");
    result = "saved";
  });
  return result as "saved" | "duplicate" | "processed";
}

export async function sourceMethods() {
  const rows = await (await database()).getAllAsync<{source: string; method: string}>("SELECT * FROM methods");
  return Object.fromEntries(rows.map(row => [row.source, row.method]));
}

export async function setSourceMethod(source: string, method: string) {
  if (!methods.some(m => m === method)) throw Error("Unknown payment method");
  await (await database()).runAsync("INSERT OR REPLACE INTO methods VALUES (?,?)", source, method);
}

export async function importCsvRows(rows: Omit<RecordRow, "id">[]) {
  const db = await database();
  await db.withTransactionAsync(async () => {
    for (const row of rows) {
      const result = await db.runAsync(
        "INSERT INTO records(date,title,amount,kind,method,category,memo) SELECT ?,?,?,?,?,?,? " +
        "WHERE NOT EXISTS (SELECT 1 FROM records WHERE date=? AND title=? AND amount=? AND kind=?)",
        row.date, row.title, row.amount, row.kind, row.method ?? "", row.category ?? "", row.memo ?? "",
        row.date, row.title, row.amount, row.kind);
      if (result.changes !== 1) throw Error("Duplicate during import");
    }
  });
}
