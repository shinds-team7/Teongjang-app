import { gcm } from "@noble/ciphers/aes.js";
import { pbkdf2Async } from "@noble/hashes/pbkdf2.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { concatBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import type { RecordRow } from "./deviceRecords.android";

const header = utf8ToBytes("TJL1");
export const backupLimit = 16 * 1024 * 1024;

function validate(rows: RecordRow[]) {
  if (!Array.isArray(rows)) throw Error("Invalid file");
  const ids = new Set<number>();
  return rows.map(({ id, date, title, amount, kind, method, category, memo, occurredAt }) => {
    if (!Number.isSafeInteger(id) || id <= 0 || ids.has(id) ||
        !Number.isSafeInteger(amount) || amount < 1 || amount >= 1e12 ||
        typeof title !== "string" || !title.trim() || title.length > 40 ||
        typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
        new Date(date).toISOString().slice(0, 10) !== date ||
        (kind !== "INCOME" && kind !== "EXPENSE")) throw Error("Invalid record");
    if ((method !== undefined && !["", "현금", "체크카드", "신용카드", "간편결제"].includes(method)) ||
        (category !== undefined && (typeof category !== "string" || category.length > 40))) throw Error("Invalid fields");
    if ((memo !== undefined && (typeof memo !== "string" || memo.length > 200)) ||
        (occurredAt !== undefined && (typeof occurredAt !== "string" ||
          (occurredAt && (!Number.isFinite(Date.parse(occurredAt)) ||
            new Date(Date.parse(occurredAt) + 32400000).toISOString().slice(0, 10) !== date))))) throw Error("Invalid details");
    ids.add(id);
    return { id, date, title, amount, kind, ...(method ? { method } : {}), ...(category ? { category } : {}),
      ...(memo ? { memo } : {}), ...(occurredAt ? { occurredAt } : {}) };
  });
}

async function derive(password: string, salt: Uint8Array) {
  if (password.trim().length < 10 || password.length > 128) throw Error("Password length");
  return pbkdf2Async(sha256, utf8ToBytes(password), salt, { c: 600000, dkLen: 32, asyncTick: 10 });
}

export async function seal(rows: RecordRow[], password: string, random: (n: number) => Promise<Uint8Array>) {
  const plain = utf8ToBytes(JSON.stringify(validate(rows)));
  if (plain.length + 48 > backupLimit) throw Error("Too large");
  const salt = await random(16);
  const nonce = await random(12);
  const key = await derive(password, salt);
  try {
    return concatBytes(header, salt, nonce, gcm(key, nonce, header).encrypt(plain));
  } finally {
    key.fill(0);
    plain.fill(0);
  }
}

export async function unseal(file: Uint8Array, password: string) {
  if (file.length > backupLimit || file.length < 50 || !header.every((v, i) => file[i] === v))
    throw Error("Invalid version or size");
  const key = await derive(password, file.slice(4, 20));
  try {
    const plain = gcm(key, file.slice(20, 32), header).decrypt(file.slice(32));
    try {
      return validate(JSON.parse(new TextDecoder().decode(plain)));
    } finally { plain.fill(0); }
  } finally { key.fill(0); }
}
