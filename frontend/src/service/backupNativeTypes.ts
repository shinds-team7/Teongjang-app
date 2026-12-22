/** Local module `modules/backup-file` (Android). Missing in app builds made before it (3.0.0–3.1.0 33). */
export type BackupNative = {
  /** Android's save screen. The new file's uri, or null when the person backs out. */
  create(name: string, mime: string): Promise<string | null>;
  /** Writes and reads back. Rejects with code ERR_BACKUP_NO_SPACE / ERR_BACKUP_WRITE / ERR_BACKUP_VERIFY. */
  write(uri: string, bytes: Uint8Array): Promise<number>;
  remove(uri: string): Promise<boolean>;
  pbkdf2(password: Uint8Array, salt: Uint8Array, iterations: number, length: number): Promise<Uint8Array>;
  aesGcm(encrypt: boolean, key: Uint8Array, nonce: Uint8Array, aad: Uint8Array, data: Uint8Array): Promise<Uint8Array | null>;
};
