import { gcm } from "@noble/ciphers/aes.js";
import { pbkdf2 } from "@noble/hashes/pbkdf2.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { utf8ToBytes } from "@noble/hashes/utils.js";
import { CryptoDigestAlgorithm, digest, getRandomBytesAsync } from "expo-crypto";
import type { BackupTools } from "@/local/backup";
import { backupNative } from "./backupNative";
import type { BackupNative } from "./backupNativeTypes";

const same = (a: Uint8Array | null, b: Uint8Array) => !!a && a.length === b.length && a.every((v, i) => b[i] === v);

let agreed: Promise<boolean> | undefined;
/**
 * Before the first native use, the native PBKDF2 and AES-GCM must give exactly the JavaScript bytes for a fixed
 * input. If they ever differed, files made on one side could not be opened on the other, so the app falls back
 * to JavaScript (slow but compatible).
 */
export function nativeAgrees(n: BackupNative): Promise<boolean> {
  return (agreed ??= (async () => {
    try {
      const password = utf8ToBytes("텅장 확인 암호 0000");
      const salt = Uint8Array.from({ length: 16 }, (_, i) => i * 3);
      const key = await n.pbkdf2(password, salt, 3, 32);
      if (!same(key, pbkdf2(sha256, password, salt, { c: 3, dkLen: 32 }))) return false;
      const nonce = Uint8Array.from({ length: 12 }, (_, i) => i + 7);
      const aad = utf8ToBytes("TJL3");
      const data = utf8ToBytes('{"v":1,"rows":[]}');
      const sealed = await n.aesGcm(true, key, nonce, aad, data);
      if (!same(sealed, gcm(key, nonce, aad).encrypt(data))) return false;
      return same(await n.aesGcm(false, key, nonce, aad, sealed!), data);
    } catch {
      return false;
    }
  })());
}

/** The tools for src/local/backup.ts: native when the installed app has the module and it checks out. */
export async function backupTools(native: BackupNative | null = backupNative): Promise<BackupTools> {
  const tools: BackupTools = {
    random: getRandomBytesAsync,
    sha256: async (data) => new Uint8Array(await digest(CryptoDigestAlgorithm.SHA256, data as Uint8Array<ArrayBuffer>)),
  };
  if (native && (await nativeAgrees(native))) {
    tools.pbkdf2 = (p, s, c, l) => native.pbkdf2(p, s, c, l);
    tools.gcm = (e, k, n, a, d) => native.aesGcm(e, k, n, a, d);
  }
  return tools;
}
