// In-memory ledger with write-through persistence. Every request runs in `run`, one at a time (like the old
// server's row locks). Changes made by a request are saved together; if the request throws, they are undone.

export type Change = { col: string; id: string; value: unknown | null };

/** Where rows are kept: encrypted SQLite on the phone, browser storage on the web, memory in tests. */
export interface Persistence {
  load(): Promise<Change[]>;
  save(changes: Change[]): Promise<void>;
  clear(): Promise<void>;
}

export class MemoryPersistence implements Persistence {
  rows = new Map<string, unknown>();
  saves = 0;
  fail = false;
  async load() {
    return [...this.rows].map(([key, value]) => {
      const i = key.indexOf("\u0000");
      return { col: key.slice(0, i), id: key.slice(i + 1), value: structuredCopy(value) };
    });
  }
  async save(changes: Change[]) {
    if (this.fail) throw new Error("save failed");
    this.saves++;
    for (const c of changes) {
      const key = c.col + "\u0000" + c.id;
      if (c.value === null) this.rows.delete(key);
      else this.rows.set(key, structuredCopy(c.value));
    }
  }
  async clear() {
    this.rows.clear();
  }
}

function structuredCopy<T>(v: T): T {
  return v === undefined ? v : JSON.parse(JSON.stringify(v));
}

export class Store {
  private cols = new Map<string, Map<string, unknown>>();
  private pending: Map<string, { col: string; id: string; before: unknown | undefined }> | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private loaded = false;
  /** A save reported an error: storage may or may not hold it, so read the rows again before the next request. */
  private stale = false;

  constructor(private readonly persistence: Persistence) {}

  /** Called only inside the queue of `run`, so it never overlaps itself. */
  private async ensureLoaded() {
    if (this.loaded && !this.stale) return;
    let rows: Change[];
    try {
      rows = await this.persistence.load();
    } catch (e) {
      if (!this.loaded) throw e;
      return; // keep the undone memory and try again on the next request
    }
    this.cols.clear();
    for (const r of rows) this.col(r.col).set(r.id, r.value);
    this.loaded = true;
    this.stale = false;
  }

  private col(name: string) {
    let c = this.cols.get(name);
    if (!c) this.cols.set(name, (c = new Map()));
    return c;
  }

  /** Runs one request with exclusive access. Reads and writes inside see a consistent ledger. */
  run<T>(task: (s: Store) => T | Promise<T>): Promise<T> {
    const result = this.queue.then(async () => {
      await this.ensureLoaded();
      this.pending = new Map();
      try {
        const value = await task(this);
        const changes = [...this.pending.values()].map(({ col, id }) => ({
          col,
          id,
          value: this.cols.get(col)?.has(id) ? structuredCopy(this.cols.get(col)!.get(id)) : null,
        }));
        if (changes.length)
          await this.persistence.save(changes).catch((e) => {
            this.stale = true;
            throw e;
          });
        return value;
      } catch (e) {
        this.rollback();
        throw e;
      } finally {
        this.pending = null;
      }
    });
    this.queue = result.catch(() => undefined);
    return result;
  }

  private rollback() {
    if (!this.pending) return;
    for (const { col, id, before } of this.pending.values()) {
      if (before === undefined) this.col(col).delete(id);
      else this.col(col).set(id, before);
    }
  }

  private touch(col: string, id: string) {
    if (!this.pending) throw new Error("Store write outside run()");
    const key = col + "\u0000" + id;
    if (!this.pending.has(key)) {
      const c = this.col(col);
      this.pending.set(key, { col, id, before: c.has(id) ? structuredCopy(c.get(id)) : undefined });
    }
  }

  get<T>(col: string, id: string | number): T | undefined {
    const v = this.col(col).get(String(id)) as T | undefined;
    return v === undefined ? undefined : structuredCopy(v);
  }

  all<T>(col: string): T[] {
    return [...this.col(col).values()].map((v) => structuredCopy(v) as T);
  }

  /** Matching rows, copied. Cheaper than all() on big collections: only kept rows are copied. `keep` must not change the row. */
  where<T>(col: string, keep: (row: Readonly<T>) => boolean): T[] {
    const out: T[] = [];
    for (const v of this.col(col).values()) if (keep(v as T)) out.push(structuredCopy(v) as T);
    return out;
  }

  /** Reads every row without copying (sums, lookups). `visit` must not change the row or keep it after returning. */
  scan<T>(col: string, visit: (row: Readonly<T>) => void) {
    for (const v of this.col(col).values()) visit(v as T);
  }

  count(col: string) {
    return this.col(col).size;
  }

  put<T>(col: string, id: string | number, value: T): T {
    this.touch(col, String(id));
    this.col(col).set(String(id), structuredCopy(value));
    return value;
  }

  delete(col: string, id: string | number) {
    if (!this.col(col).has(String(id))) return false;
    this.touch(col, String(id));
    this.col(col).delete(String(id));
    return true;
  }

  /** Next numeric id of a collection (never reused, kept with the data). */
  nextId(col: string) {
    const seq = (this.get<number>("seq", col) ?? 0) + 1;
    this.put("seq", col, seq);
    return seq;
  }

  /** Removes everything (data reset). */
  async wipe() {
    await this.run(async () => {
      for (const [name, c] of this.cols) for (const id of [...c.keys()]) this.delete(name, id);
    });
  }

  /** Replaces the whole ledger with rows (restore). Runs as one request. */
  async replaceAll(rows: Change[], canReplace?: (store: Store) => boolean) {
    await this.run(async () => {
      if (canReplace && !canReplace(this)) throw new Error("Ledger changed before import");
      for (const [name, c] of this.cols) for (const id of [...c.keys()]) this.delete(name, id);
      for (const r of rows) if (r.value !== null) this.put(r.col, r.id, r.value);
    });
  }

  /** All rows, for backup. */
  snapshot(): Promise<Change[]> {
    return this.run(() => {
      const out: Change[] = [];
      for (const [col, c] of this.cols) for (const [id, value] of c) out.push({ col, id, value: structuredCopy(value) });
      return out;
    });
  }
}
