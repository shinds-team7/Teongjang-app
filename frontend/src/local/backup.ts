// Encrypted backup file of the whole on-device ledger.
// File = "TJL3" + salt(16) + nonce(12) + AES-256-GCM(JSON {v:1, rows}); key = PBKDF2-SHA256(password, salt, 600k).
// The password never leaves the device and is not stored; a lost password means the file cannot be opened.
import { gcm } from "@noble/ciphers/aes.js";
import { pbkdf2Async } from "@noble/hashes/pbkdf2.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { concatBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import { C } from "./ledger";
import { isDate } from "./time";
import type { Change } from "./store";

const HEADER = utf8ToBytes("TJL3");
export const BACKUP_LIMIT = 32 * 1024 * 1024;
const COLLECTIONS = new Set<string>([...Object.values(C), "seq"]);
const ROW_LIMIT = 500_000;

export class BackupError extends Error {
  constructor(public reason: "password" | "file" | "size") {
    super(reason);
  }
}

/** Rows a backup may hold: known collections, short string ids, plain JSON values. */
export function validateRows(rows: unknown): Change[] {
  if (!Array.isArray(rows) || rows.length > ROW_LIMIT) throw new BackupError("file");
  const seen = new Set<string>();
  return rows.map((r) => {
    if (!r || typeof r !== "object") throw new BackupError("file");
    const { col, id, value } = r as Record<string, unknown>;
    if (typeof col !== "string" || !COLLECTIONS.has(col) || typeof id !== "string" || !id || id.length > 200)
      throw new BackupError("file");
    if (value === null || value === undefined || (typeof value !== "object" && typeof value !== "number"))
      throw new BackupError("file");
    const key = col + "\u0000" + id;
    if (seen.has(key)) throw new BackupError("file");
    seen.add(key);
    return { col, id, value };
  });
}

/** Check the relationships that keep restored records readable and new ids from overwriting old ones. */
export function validateRestore(rows: Change[]) {
  const sequences = new Map(rows.filter(r => r.col === "seq").map(r => [r.id, r.value]));
  const categories = new Set(rows.filter(r => r.col === C.categories).map(r => r.id));
  const profile = rows.find(r => r.col === C.single && r.id === "profile")?.value;
  const configured = rows.some(r => r.col === C.single && r.id === "settings");
  if (!profile || typeof profile !== "object" || !("onboarded" in profile) || profile.onboarded !== configured)
    throw new BackupError("file");
  for (const { col, id, value } of rows) {
    if (col === "seq") {
      if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw new BackupError("file");
      continue;
    }
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new BackupError("file");
    const row = value as Record<string, unknown>;
    if (col === C.single) {
      if (id === "settings" && (!Number.isSafeInteger(row.balance) || !Number.isSafeInteger(row.balanceAt) ||
          !Number.isSafeInteger(row.payday) || !Array.isArray(row.dayWeights) || row.dayWeights.length !== 7))
        throw new BackupError("file");
      continue;
    }
    if (col === C.dailyBudgets || col === C.outfits) continue;
    const last = sequences.get(col);
    if (typeof last !== "number" || typeof row.id !== "number" || !Number.isSafeInteger(row.id) ||
        row.id <= 0 || String(row.id) !== id || last < row.id) throw new BackupError("file");
    if (col === C.transactions || col === C.plans) {
      if (!categories.has(String(row.categoryId)) || !Number.isSafeInteger(row.amount) ||
          (col === C.plans ? !isDate(row.date) : !Number.isSafeInteger(row.occurredAt)))
        throw new BackupError("file");
    }
  }
}

export function checkPassword(password: string) {
  return password.trim().length >= 10 && password.length <= 128;
}

async function derive(password: string, salt: Uint8Array) {
  if (!checkPassword(password)) throw new BackupError("password");
  return pbkdf2Async(sha256, utf8ToBytes(password), salt, { c: 600_000, dkLen: 32, asyncTick: 10 });
}

export async function sealBackup(rows: Change[], password: string, random: (n: number) => Promise<Uint8Array>) {
  const plain = utf8ToBytes(JSON.stringify({ v: 1, rows: validateRows(rows) }));
  if (plain.length + 48 > BACKUP_LIMIT) throw new BackupError("size");
  const salt = await random(16);
  const nonce = await random(12);
  const key = await derive(password, salt);
  try {
    return concatBytes(HEADER, salt, nonce, gcm(key, nonce, HEADER).encrypt(plain));
  } finally {
    key.fill(0);
    plain.fill(0);
  }
}

export async function unsealBackup(file: Uint8Array, password: string): Promise<Change[]> {
  if (file.length > BACKUP_LIMIT) throw new BackupError("size");
  if (file.length < 50 || !HEADER.every((v, i) => file[i] === v)) throw new BackupError("file");
  const key = await derive(password, file.slice(4, 20));
  let plain: Uint8Array;
  try {
    plain = gcm(key, file.slice(20, 32), HEADER).decrypt(file.slice(32));
  } catch {
    // A wrong password and a damaged file look the same to AES-GCM.
    throw new BackupError("password");
  } finally {
    key.fill(0);
  }
  try {
    let data: unknown;
    try {
      data = JSON.parse(new TextDecoder().decode(plain));
    } catch {
      throw new BackupError("file");
    }
    if (!data || typeof data !== "object" || (data as { v?: unknown }).v !== 1) throw new BackupError("file");
    const rows = validateRows((data as { rows?: unknown }).rows);
    validateRestore(rows);
    return rows;
  } finally {
    plain.fill(0);
  }
}

/** How many transactions a backup holds (shown before replacing). */
export function countTransactions(rows: Change[]) {
  return rows.filter((r) => r.col === C.transactions).length;
}

export type BackupSummary = { transactions: number; categories: number; latest: number | null };

/** 복원 전에 지금 기기와 백업 파일을 견주어 보여 줄 요약(거래 수, 분류 수, 가장 늦은 거래 시각 ms) */
export function backupSummary(rows: Change[]): BackupSummary {
  let latest: number | null = null;
  let transactions = 0;
  let categories = 0;
  for (const r of rows) {
    if (r.value === null) continue;
    if (r.col === C.categories) categories++;
    if (r.col !== C.transactions) continue;
    transactions++;
    const at = (r.value as { occurredAt?: unknown }).occurredAt;
    if (typeof at === "number" && Number.isFinite(at) && (latest === null || at > latest)) latest = at;
  }
  return { transactions, categories, latest };
}

/** 지금 기기에 백업 파일보다 늦은 거래가 있거나 거래가 더 많으면 복원 때 잃는다 */
export function restoreLosesRecent(current: BackupSummary, file: BackupSummary) {
  if (!current.transactions) return false;
  return current.transactions > file.transactions ||
    (current.latest !== null && (file.latest === null || current.latest > file.latest));
}
