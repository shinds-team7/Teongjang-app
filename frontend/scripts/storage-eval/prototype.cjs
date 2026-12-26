// Storage prototype for #513. Not part of the app: nothing in src/ imports it and it only opens files it creates.
// The real Ledger and Store run on three ways of keeping the same data:
//   A "memory"  - today's design: every row of `rows` is loaded into memory, changes are written through.
//   C "indexed" - the same `rows` table read and written directly in one SQL transaction, plus expression indexes.
//   B "columns" - like C, but transactions move to their own table with real columns.
const { DatabaseSync } = require("node:sqlite");
const { loadTs } = require("../../test/helpers/load-ts.cjs");

const { Store } = loadTs("local/store.ts");
const { Ledger } = loadTs("local/ledger.ts");
const time = loadTs("local/time.ts");

// The app's key is 64 hex characters given as a passphrase (src/local/persist.ts). This one is for synthetic files only.
const KEY = "ab".repeat(32);

/** engine: "plain" (node:sqlite) or "cipher" (a SQLCipher-compatible module, path in SQLCIPHER_MODULE). */
function openDb(file, engine = "plain", key = `'${KEY}'`) {
  if (engine === "plain") return new DatabaseSync(file);
  const db = new (require(process.env.SQLCIPHER_MODULE))(file);
  for (const p of ["cipher='sqlcipher'", "legacy=4", "key=" + key]) db.pragma(p);
  return db;
}
const ROWS = "CREATE TABLE IF NOT EXISTS rows (col TEXT NOT NULL, id TEXT NOT NULL, json TEXT NOT NULL, PRIMARY KEY (col, id));";

/** Same statements as src/local/persist.ts, without the async bridge. `beforeWrite(n)` lets a check stop part way. */
function rowsPersistence(db, beforeWrite = () => {}) {
  db.exec(ROWS);
  return {
    async load() {
      return db.prepare("SELECT col, id, json FROM rows").all().map((r) => ({ col: r.col, id: r.id, value: JSON.parse(r.json) }));
    },
    async save(changes) {
      const put = db.prepare("INSERT OR REPLACE INTO rows (col, id, json) VALUES (?, ?, ?)");
      const del = db.prepare("DELETE FROM rows WHERE col = ? AND id = ?");
      inTransaction(db, () => {
        changes.forEach((c, n) => {
          beforeWrite(n);
          if (c.value === null) del.run(c.col, c.id);
          else put.run(c.col, c.id, JSON.stringify(c.value));
        });
      });
    },
    async clear() {
      db.exec("DELETE FROM rows");
    },
  };
}

function inTransaction(db, task) {
  db.exec("BEGIN");
  try {
    const value = task();
    db.exec("COMMIT");
    return value;
  } catch (e) {
    // A full disk can end the transaction by itself; a second ROLLBACK would then hide the first error.
    if (db.isTransaction ?? db.inTransaction) db.exec("ROLLBACK");
    throw e;
  }
}

const J = (name) => `json_extract(json, '$.${name}')`;
const LAYOUTS = {
  indexed: {
    schema:
      ROWS +
      `CREATE INDEX IF NOT EXISTS tx_at ON rows (${J("occurredAt")}, ${J("type")}, ${J("fromFixed")}, ${J("amount")}) WHERE col = 'transactions';` +
      `CREATE INDEX IF NOT EXISTS tx_key ON rows (${J("idempotencyKey")}) WHERE col = 'transactions';`,
    // Without INDEXED BY, SQLite prefers the primary key (col = ...) and reads every transaction.
    from: "rows INDEXED BY tx_at WHERE col = 'transactions' AND",
    byKey: "rows INDEXED BY tx_key WHERE col = 'transactions' AND",
    at: J("occurredAt"),
    type: J("type"),
    fixed: J("fromFixed"),
    amount: J("amount"),
    key: J("idempotencyKey"),
  },
  columns: {
    schema:
      ROWS +
      "CREATE TABLE IF NOT EXISTS tx (id TEXT PRIMARY KEY, at INTEGER NOT NULL, type TEXT NOT NULL, fixed INTEGER NOT NULL, amount INTEGER NOT NULL, key TEXT, json TEXT NOT NULL) WITHOUT ROWID;" +
      "CREATE INDEX IF NOT EXISTS tx_at ON tx (at, type, fixed, amount); CREATE INDEX IF NOT EXISTS tx_key ON tx (key);",
    from: "tx WHERE",
    byKey: "tx WHERE",
    at: "at",
    type: "type",
    fixed: "fixed",
    amount: "amount",
    key: "key",
  },
};

/** Store's interface without the in-memory copy: reads and writes go to SQLite inside one transaction. */
class SqlStore {
  constructor(db, layout, beforeWrite = () => {}) {
    this.db = db;
    this.layout = layout;
    this.sql = LAYOUTS[layout];
    this.beforeWrite = beforeWrite;
    this.writes = 0;
    this.queue = Promise.resolve();
    this.statements = new Map();
    db.exec(this.sql.schema);
  }
  q(sql) {
    let s = this.statements.get(sql);
    if (!s) this.statements.set(sql, (s = this.db.prepare(sql)));
    return s;
  }
  run(task) {
    const result = this.queue.then(() => inTransaction(this.db, () => task(this)));
    this.queue = result.catch(() => {});
    return result;
  }
  own(col) {
    return this.layout === "columns" && col === "transactions";
  }
  get(col, id) {
    const r = this.own(col)
      ? this.q("SELECT json FROM tx WHERE id = ?").get(String(id))
      : this.q("SELECT json FROM rows WHERE col = ? AND id = ?").get(col, String(id));
    return r ? JSON.parse(r.json) : undefined;
  }
  all(col) {
    const rows = this.own(col) ? this.q("SELECT json FROM tx").all() : this.q("SELECT json FROM rows WHERE col = ?").all(col);
    return rows.map((r) => JSON.parse(r.json));
  }
  /** `hint` (set by IndexedLedger) narrows the rows with an index; `keep` still decides. */
  where(col, keep) {
    const hint = this.hint;
    this.hint = undefined;
    const rows = hint
      ? this.q(`SELECT json FROM ${this.sql[hint.from ?? "from"]} ${hint.sql}`).all(...hint.args).map((r) => JSON.parse(r.json))
      : this.all(col);
    return rows.filter(keep);
  }
  scan(col, visit) {
    this.all(col).forEach(visit);
  }
  count(col) {
    return this.own(col)
      ? this.q("SELECT COUNT(*) n FROM tx").get().n
      : this.q("SELECT COUNT(*) n FROM rows WHERE col = ?").get(col).n;
  }
  put(col, id, value) {
    this.beforeWrite(this.writes++);
    const json = JSON.stringify(value);
    if (this.own(col))
      this.q("INSERT OR REPLACE INTO tx (id, at, type, fixed, amount, key, json) VALUES (?, ?, ?, ?, ?, ?, ?)").run(
        String(id), value.occurredAt, value.type, value.fromFixed ? 1 : 0, value.amount, value.idempotencyKey ?? null, json);
    else this.q("INSERT OR REPLACE INTO rows (col, id, json) VALUES (?, ?, ?)").run(col, String(id), json);
    return value;
  }
  delete(col, id) {
    const r = this.own(col)
      ? this.q("DELETE FROM tx WHERE id = ?").run(String(id))
      : this.q("DELETE FROM rows WHERE col = ? AND id = ?").run(col, String(id));
    return r.changes > 0;
  }
  nextId(col) {
    const seq = (this.get("seq", col) ?? 0) + 1;
    this.put("seq", col, seq);
    return seq;
  }
  dump() {
    const out = this.q("SELECT col, id, json FROM rows").all();
    if (this.layout === "columns") for (const r of this.q("SELECT id, json FROM tx").all()) out.push({ col: "transactions", ...r });
    return out.map((r) => ({ col: r.col, id: r.id, value: JSON.parse(r.json) }));
  }
  snapshot() {
    return this.run(() => this.dump());
  }
  replaceAll(rows) {
    return this.run(() => {
      this.db.exec("DELETE FROM rows");
      if (this.layout === "columns") this.db.exec("DELETE FROM tx");
      for (const r of rows) this.put(r.col, r.id, r.value);
    });
  }
}

/** The real Ledger; only its three full scans of the transactions are pointed at an index. */
class IndexedLedger extends Ledger {
  constructor(store, clock) {
    super(store, clock);
    this.store = store;
  }
  txInRange(from, to) {
    this.store.hint = { sql: `${this.store.sql.at} >= ? AND ${this.store.sql.at} < ?`, args: [from, to] };
    return super.txInRange(from, to);
  }
  compute(today, ...rest) {
    const st = this.store.get("single", "settings");
    if (st) this.store.hint = { sql: `${this.store.sql.at} >= ?`, args: [Math.min(st.balanceAt, time.startOf(time.weekStart(today)))] };
    return super.compute(today, ...rest);
  }
  createTransaction(raw, key) {
    if (key) {
      this.profile();
      this.store.hint = { from: "byKey", sql: `${this.store.sql.key} = ?`, args: [key.trim()] };
    }
    try {
      return super.createTransaction(raw, key);
    } finally {
      this.store.hint = undefined;
    }
  }
  history() {
    const s = this.store;
    const budgets = s.all("dailyBudgets").sort((a, b) => (a.date < b.date ? -1 : 1)).map((d) => [d.date, d.dailyBudget]);
    const spent = new Map();
    if (budgets.length)
      for (const r of s.q(
        `SELECT (${s.sql.at} + 32400000) / 86400000 AS day, SUM(${s.sql.amount}) AS total FROM ${s.sql.from} ${s.sql.at} >= ?` +
          ` AND ${s.sql.type} = 'EXPENSE' AND ${s.sql.fixed} = 0 GROUP BY 1`,
      ).all(time.startOf(budgets[0][0])))
        spent.set(new Date(r.day * 86400000).toISOString().slice(0, 10), r.total);
    const attended = new Set(s.all("coins").filter((c) => c.reason === "ATTENDANCE").map((c) => c.refKey));
    return { budgets, spent, attended };
  }
}

/** Opens a ledger file in one of the three designs. */
function openLedger(kind, file, { engine, clock, beforeWrite, key } = {}) {
  const db = openDb(file, engine, key);
  const store = kind === "memory" ? new Store(rowsPersistence(db, beforeWrite)) : new SqlStore(db, kind, beforeWrite);
  const ledger = kind === "memory" ? new Ledger(store, clock) : new IndexedLedger(store, clock);
  return { db, store, ledger, run: (task) => store.run(() => task(ledger)), close: () => db.close() };
}

/** Synthetic ledger rows: `count` transactions, five a day, ending on `now`. Fixed seed, no real records. */
async function syntheticRows(count, now) {
  const { MemoryPersistence } = loadTs("local/store.ts");
  const store = new Store(new MemoryPersistence());
  const ledger = new Ledger(store, () => now - 3 * 86400000);
  await store.run(() =>
    ledger.putSettings({ balance: 1500000, payday: 25, incomeAmount: 2500000, cardUnpaid: 50000, seedBase: 100000,
      fixedExpenses: [{ name: "월세", amount: 450000, day: 5 }, { name: "통신", amount: 55000, day: 20 }],
      protectedItems: [{ name: "적금", amount: 300000 }] }));
  let seed = 513;
  const random = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  await store.run((s) => {
    const today = time.dateOf(now);
    for (let i = 0; i < count; i++) {
      const id = i + 1;
      const occurredAt = time.startOf(time.addDays(today, -Math.floor((count - 1 - i) / 5))) + random(9 * 3600) * 1000;
      s.put("transactions", id, { id, categoryId: 1 + random(12), type: "EXPENSE", amount: 1000 + random(300) * 100, title: "합성 거래 " + random(500),
        memo: random(4) ? null : "합성 메모", occurredAt, createdAt: occurredAt, updatedAt: occurredAt, idempotencyKey: "synthetic-" + id, fromFixed: false });
    }
    for (let d = Math.floor((count - 1) / 5); d > 0; d--) {
      const date = time.addDays(today, -d);
      s.put("dailyBudgets", date, { date, dailyBudget: 20000 + random(200) * 100 });
    }
    s.put("seq", "transactions", count);
  });
  return JSON.parse(JSON.stringify(await store.snapshot()));
}

module.exports = { openDb, openLedger, syntheticRows, inTransaction, time, KEY };
