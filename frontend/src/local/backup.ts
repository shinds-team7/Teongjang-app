// Backup file of the whole on-device ledger. Two formats, told apart by the first four bytes:
// - "TJL3" (with a password): "TJL3" + salt(16) + nonce(12) + AES-256-GCM(JSON {v:1, rows}, aad "TJL3"),
//   key = PBKDF2-SHA256(password, salt, 600k). The password never leaves the device; a lost password means
//   the file cannot be opened.
// - "TJP1" (no password, 3.1): "TJP1" + SHA-256(JSON)(32) + JSON {v:1, rows}. Anyone with the file can read it;
//   the hash only catches a damaged or cut file. Restoring runs the same checks as TJL3.
// The slow steps (PBKDF2, AES-GCM, SHA-256) come from `tools`, so the app can use the platform's native code
// (modules/backup-file, expo-crypto) and tests can use Node. JavaScript fallbacks give the same bytes.
import { gcm } from "@noble/ciphers/aes.js";
import { pbkdf2Async } from "@noble/hashes/pbkdf2.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { concatBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import { C } from "./ledger";
import { isDate } from "./time";
import type { Change } from "./store";

const LOCKED = utf8ToBytes("TJL3");
const OPEN = utf8ToBytes("TJP1");
const ITERATIONS = 600_000;
export const BACKUP_LIMIT = 32 * 1024 * 1024;
const COLLECTIONS = new Set<string>([...Object.values(C), "seq"]);
const ROW_LIMIT = 500_000;

export type BackupTools = {
  random(n: number): Promise<Uint8Array>;
  sha256(data: Uint8Array): Promise<Uint8Array>;
  /** Native PBKDF2-HMAC-SHA256 over the UTF-8 password bytes. Missing: JavaScript (slow on phones). */
  pbkdf2?(password: Uint8Array, salt: Uint8Array, iterations: number, length: number): Promise<Uint8Array>;
  /** Native AES-256-GCM, tag appended. Returns null when the tag check fails. Missing: JavaScript. */
  gcm?(encrypt: boolean, key: Uint8Array, nonce: Uint8Array, aad: Uint8Array, data: Uint8Array): Promise<Uint8Array | null>;
};

export class BackupError extends Error {
  constructor(public reason: "password" | "file" | "size" | "damaged") {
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

/** Which kind of backup file this is, from its first bytes. "unknown": not a 텅장관리 backup (or too short). */
export function backupKind(file: Uint8Array): "locked" | "open" | "unknown" {
  const starts = (h: Uint8Array) => h.every((v, i) => file[i] === v);
  if (file.length >= 50 && starts(LOCKED)) return "locked";
  if (file.length >= 38 && starts(OPEN)) return "open";
  return "unknown";
}

async function derive(password: string, salt: Uint8Array, tools: BackupTools) {
  if (!checkPassword(password)) throw new BackupError("password");
  const bytes = utf8ToBytes(password);
  try {
    return tools.pbkdf2
      ? await tools.pbkdf2(bytes, salt, ITERATIONS, 32)
      : await pbkdf2Async(sha256, bytes, salt, { c: ITERATIONS, dkLen: 32, asyncTick: 10 });
  } finally {
    bytes.fill(0);
  }
}

async function aes(tools: BackupTools, encrypt: boolean, key: Uint8Array, nonce: Uint8Array, data: Uint8Array) {
  if (tools.gcm) return tools.gcm(encrypt, key, nonce, LOCKED, data);
  const cipher = gcm(key, nonce, LOCKED);
  if (encrypt) return cipher.encrypt(data);
  try {
    return cipher.decrypt(data);
  } catch {
    return null;
  }
}

const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => b[i] === v);

/** Makes a backup file. With a password: TJL3 (encrypted). With null: TJP1 (readable by anyone with the file). */
export async function sealBackup(rows: Change[], password: string | null, tools: BackupTools) {
  if (password !== null && !checkPassword(password)) throw new BackupError("password");
  const plain = utf8ToBytes(JSON.stringify({ v: 1, rows: validateRows(rows) }));
  if (plain.length + 48 > BACKUP_LIMIT) throw new BackupError("size");
  if (password === null) return concatBytes(OPEN, await tools.sha256(plain), plain);
  const salt = await tools.random(16);
  const nonce = await tools.random(12);
  const key = await derive(password, salt, tools);
  try {
    const sealed = await aes(tools, true, key, nonce, plain);
    if (!sealed || sealed.length !== plain.length + 16) throw new Error("Encryption failed");
    return concatBytes(LOCKED, salt, nonce, sealed);
  } finally {
    key.fill(0);
    plain.fill(0);
  }
}

function readRows(plain: Uint8Array): Change[] {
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
}

/** Opens a TJL3 file. A wrong password and a damaged file look the same to AES-GCM: both are "password". */
export async function unsealBackup(file: Uint8Array, password: string, tools: BackupTools): Promise<Change[]> {
  if (file.length > BACKUP_LIMIT) throw new BackupError("size");
  if (backupKind(file) !== "locked") throw new BackupError("file");
  const key = await derive(password, file.slice(4, 20), tools);
  let plain: Uint8Array | null;
  try {
    plain = await aes(tools, false, key, file.slice(20, 32), file.slice(32));
  } finally {
    key.fill(0);
  }
  if (!plain) throw new BackupError("password");
  try {
    return readRows(plain);
  } finally {
    plain.fill(0);
  }
}

/** Opens a TJP1 file (no password). A changed or cut file fails the hash: "damaged". */
export async function openBackup(file: Uint8Array, tools: BackupTools): Promise<Change[]> {
  if (file.length > BACKUP_LIMIT) throw new BackupError("size");
  if (backupKind(file) !== "open") throw new BackupError("file");
  const plain = file.slice(36);
  if (!same(await tools.sha256(plain), file.slice(4, 36))) throw new BackupError("damaged");
  return readRows(plain);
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
