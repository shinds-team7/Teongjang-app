const { test } = require("node:test");
const assert = require("node:assert/strict");
const { DatabaseSync } = require("node:sqlite");
const ts = require("typescript");
const fs = require("node:fs");

// SQLite runs real DDL and CRUD. Cipher availability and OS keychain are simulated.
function setup(cipher = true, pages = 0) {
  const db = new DatabaseSync(":memory:");
  const calls = [];
  const native = {
    async getFirstAsync(sql, ...args) {
      if (sql === "PRAGMA cipher_version") return cipher ? { cipher_version: "4" } : null;
      if (sql === "PRAGMA page_count") return { page_count: pages };
      return db.prepare(sql).get(...args);
    },
    async execAsync(sql) {
      if (sql.startsWith("PRAGMA key")) { calls.push("key"); return; }
      calls.push("schema");
      db.exec(sql);
    },
    async withTransactionAsync(task) {
      db.exec("BEGIN");
      try { await task(); db.exec("COMMIT"); }
      catch (e) { db.exec("ROLLBACK"); throw e; }
    },
    async runAsync(sql, ...args) { return db.prepare(sql).run(...args); },
    async getAllAsync(sql, ...args) { return db.prepare(sql).all(...args); },
    async closeAsync() { db.close(); },
  };
  const modules = {
    "expo-sqlite": { openDatabaseAsync: async () => native },
    "expo-crypto": { getRandomBytesAsync: async n => new Uint8Array(n) },
    "expo-secure-store": {
      getItemAsync: async () => null,
      setItemAsync: async () => calls.push("store"),
    },
  };
  const api = {};
  const source = fs.readFileSync(require.resolve("../src/service/deviceRecords.android.ts"), "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  require("node:vm").runInNewContext(js, { exports: api, require: name => modules[name] });
  return { api, calls };
}

test("no writes without cipher or when an existing ledger lost its key", async () => {
  for (const { api, calls } of [setup(false), setup(true, 1)]) {
    await assert.rejects(api.readMonth("2026-12"));
    assert.deepEqual(calls, []);
  }
});
test("one initialization, month boundaries, amount checks and CRUD", async () => {
  const { api, calls } = setup();
  const record = { date: "2026-12-31", title: "Sam's", amount: 7000, kind: "EXPENSE" };
  await Promise.all([api.readMonth("2026-12"), api.saveRecord(record)]);
  assert.deepEqual(calls, ["store", "key", "schema"]);
  await assert.rejects(api.saveRecord({ ...record, amount: 0 }));
  const [row] = await api.readMonth("2026-12");
  assert.equal(row.title, record.title);
  await api.saveRecord({ ...record, date: "2027-01-01", kind: "INCOME" }, row.id);
  assert.equal((await api.readMonth("2026-12")).length, 0);
  assert.equal((await api.readMonth("2027-01"))[0].kind, "INCOME");
  await api.removeRecord(row.id);
  assert.equal((await api.readMonth("2027-01")).length, 0);
  await assert.rejects(api.saveRecord(record, row.id));
});

test("restore replaces once and rolls back on partial insert failure", async () => {
  const { api } = setup();
  const one = { id: 1, date: "2026-12-01", title: "식사", amount: 100, kind: "EXPENSE" };
  await api.restoreRecords([one]);
  const two = { ...one, id: 2 };
  await assert.rejects(api.restoreRecords([two, two]));
  assert.deepEqual((await api.allRecords()).map(r => r.id), [1]);
  await api.restoreRecords([two]);
  await api.restoreRecords([two]);
  assert.deepEqual((await api.allRecords()).map(r => r.id), [2]);
});

test("replayed payment IDs are idempotent and equal daily amounts require review", async () => {
  const { api } = setup();
  const row = { date: "2026-12-01", title: "식사", amount: 100, kind: "EXPENSE" };
  assert.equal(await api.recordPayment("card", row), "saved");
  assert.equal(await api.recordPayment("card", row), "processed");
  assert.equal(await api.recordPayment("sms", row), "duplicate");
  assert.equal((await api.allRecords()).length, 1);
  assert.equal(await api.recordPayment("sms", row, true), "saved");
  assert.equal((await api.allRecords()).length, 2);
});
