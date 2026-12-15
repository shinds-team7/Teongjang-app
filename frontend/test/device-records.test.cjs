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

test("source preferences apply separately and edited methods survive restore", async () => {
  const { api } = setup();
  await api.setSourceMethod("문자", "체크카드");
  await assert.rejects(api.setSourceMethod("문자", "unknown"));
  const prefs = await api.sourceMethods();
  assert.equal(prefs["문자"], "체크카드");
  assert.equal(prefs["토스"], undefined);
  const row = { title: "버스", date: "2026-12-16", amount: 1500, kind: "EXPENSE", method: prefs["문자"], category: "교통" };
  await api.recordPayment("a", row);
  const [before] = await api.allRecords();
  assert.equal(before.method, "체크카드");
  await api.saveRecord({ ...row, method: "현금" }, before.id);
  await api.restoreRecords((await api.allRecords()).map(row => ({...row, memo: "메모", occurredAt: "2026-12-16T10:20:00+09:00"})));
  const [after] = await api.allRecords();
  assert.equal(after.memo, "메모");
  assert.equal(after.occurredAt, "2026-12-16T10:20:00+09:00");
  assert.equal(after.category, "교통");
  assert.equal(after.method, "현금");
});

test("device CSV rolls back a duplicate encountered after preview", async () => {
  const {api} = setup();
  const item = { title: "책", date: "2026-12-15", amount: 100, kind: "EXPENSE", method: "현금" };
  await api.importCsvRows([item]);
  await assert.rejects(api.importCsvRows([{...item,title:"버스"},item]));
  assert.equal((await api.allRecords()).length, 1);
});

test("monthly anchors, one-time edits, future price and skipped occurrences are independent", async () => {
  const {api} = setup();
  const row = { title: "월세", date: "2024-01-31", amount: 100, kind: "EXPENSE" };
  await api.createTemplate(row, false);
  await api.createTemplate(row, true);
  await api.createTemplate(row, true);
  const list = async () => (await api.listRoutines()).templates;
  const [fav, feb] = await list();
  assert.equal((await list()).length, 2);
  assert.equal(fav.due, "");
  assert.equal(feb.due, "2024-02-29");
  await api.resolveDue(feb, "2024-02-29", "once", 50);
  await assert.rejects(api.resolveDue(feb, "2024-02-29", "once", 50));
  const march = (await list())[1];
  assert.equal(march.due, "2024-03-31");
  assert.equal(march.amount, 100);
  await api.resolveDue(march, "2024-04-01", "skip", 100);
  const april = (await list())[1];
  assert.equal(april.due, "2024-04-30");
  await api.resolveDue(april, "2024-04-30", "future", 80);
  const may = (await list())[1];
  assert.equal(may.amount, 80);
  assert.equal(may.due, "2024-05-31");
  await api.recordPayment("test", {...row, date: may.due, amount: 80});
  await assert.rejects(api.resolveDue(may, may.due, "once", 80));
  assert.equal((await list())[1].due, may.due);
  assert.equal((await api.allRecords()).length, 3);
  await api.changeLimit("식비", 10000);
  assert.equal((await api.listRoutines()).limits[0].amount, 10000);
  assert.equal((await api.allRecords()).length, 3);
  await api.changeLimit("식비", 0);
  assert.equal((await api.listRoutines()).limits.length, 0);
});
