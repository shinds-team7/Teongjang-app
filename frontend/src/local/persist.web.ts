// Web storage for the ledger: one localStorage entry per row. Browser data is not encrypted and is lost when
// the site data is cleared, so the web app says so and offers file backup.
import type { Change, Persistence } from "./store";

const PREFIX = "flexable.ledger3:";

function storage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

export class EncryptionUnavailable extends Error {}

export const persistence: Persistence = {
  async load() {
    const s = storage();
    // Not an empty ledger: new rows would reuse the ids of the rows we cannot see.
    if (!s) throw new Error("Storage unavailable");
    const out: Change[] = [];
    for (let i = 0; i < s.length; i++) {
      const key = s.key(i);
      if (!key?.startsWith(PREFIX)) continue;
      const rest = key.slice(PREFIX.length);
      const at = rest.indexOf("\u0000");
      if (at < 0) continue;
      try {
        out.push({ col: rest.slice(0, at), id: rest.slice(at + 1), value: JSON.parse(s.getItem(key) ?? "null") });
      } catch {
        // Skip a damaged row rather than losing the whole ledger.
      }
    }
    return out;
  },
  async save(changes: Change[]) {
    const s = storage();
    if (!s) throw new Error("Storage unavailable");
    const undo: [string, string | null][] = [];
    try {
      for (const c of changes) {
        const key = PREFIX + c.col + "\u0000" + c.id;
        undo.push([key, s.getItem(key)]);
        if (c.value === null) s.removeItem(key);
        else s.setItem(key, JSON.stringify(c.value));
      }
    } catch (e) {
      // Quota exceeded part way: put back what this request had written.
      for (const [key, value] of undo.reverse()) {
        if (value === null) s.removeItem(key);
        else s.setItem(key, value);
      }
      throw e;
    }
  },
  async clear() {
    const s = storage();
    if (!s) return;
    const keys: string[] = [];
    for (let i = 0; i < s.length; i++) {
      const key = s.key(i);
      if (key?.startsWith(PREFIX)) keys.push(key);
    }
    for (const key of keys) s.removeItem(key);
  },
};
