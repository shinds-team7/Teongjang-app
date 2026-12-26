// Failure, migration, rollback and backup checks for the storage prototype (#513), on synthetic data only.
//   node scripts/storage-eval/checks.cjs     (SQLCIPHER_MODULE as in bench.cjs runs them on encrypted files too)
const { test } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { openDb, openLedger, syntheticRows, inTransaction } = require("./prototype.cjs");
const { loadTs } = require("../../test/helpers/load-ts.cjs");

const NOW = Date.parse("2026-12-26T12:00:00+09:00");
const clock = () => NOW;
const KINDS = ["memory", "indexed", "columns"];
const plain = (v) => JSON.parse(JSON.stringify(v));
const sorted = (rows) => plain(rows).sort((a, b) => (a.col + "\u0000" + a.id < b.col + "\u0000" + b.id ? -1 : 1));
const body = (title) => ({ type: "EXPENSE", amount: 1000, categoryId: 1, title });

// Child process: starts replacing the ledger, then dies without a chance to clean up.
if (process.argv[2] === "die") {
  const [, , , kind, file, engine] = process.argv;
  const app = openLedger(kind, file, { engine, clock, beforeWrite: (n) => { if (n === 1500) process.kill(process.pid, "SIGKILL"); } });
  app.db.exec("PRAGMA cache_size = 10"); // spill unfinished pages into the file, the worst moment to stop
  syntheticRows(3000, NOW).then((rows) => app.store.replaceAll(rows));
  return;
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "storage-checks-"));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
let n = 0;
const newFile = () => path.join(dir, ++n + ".db");

for (const engine of process.env.SQLCIPHER_MODULE ? ["plain", "cipher"] : ["plain"]) {
  for (const kind of KINDS) {
    const name = `${kind}/${engine}: `;
    test(name + "a write that fails part way leaves the file and the running app unchanged, and a retry saves once", async () => {
      let failAt = Infinity;
      const file = newFile();
      const app = openLedger(kind, file, { engine, clock, beforeWrite: () => { if (--failAt === 0) throw new Error("write failed"); } });
      await app.store.replaceAll(await syntheticRows(200, NOW));
      await app.run((l) => l.todayBudget());
      const before = sorted(await app.store.snapshot());
      failAt = 2; // the id counter is written, the transaction row is not
      await assert.rejects(app.run((l) => l.createTransaction(body("실패"), "k")), /write failed/);
      assert.deepEqual(sorted(await app.store.snapshot()), before);
      const made = await app.run((l) => l.createTransaction(body("재시도"), "k"));
      assert.equal((await app.run((l) => l.createTransaction(body("재시도"), "k"))).id, made.id);
      const after = sorted(await app.store.snapshot());
      assert.equal(after.length, before.length + 1);
      app.close();
      const again = openLedger(kind, file, { engine, clock });
      assert.deepEqual(sorted(await again.store.snapshot()), after);
      again.close();
    });

    test(name + "a full disk keeps the old rows and the app can go on", async () => {
      const app = openLedger(kind, newFile(), { engine, clock });
      await app.store.replaceAll(await syntheticRows(200, NOW));
      const before = sorted(await app.store.snapshot());
      const pages = Object.values(app.db.prepare("PRAGMA page_count").get())[0];
      app.db.exec(`PRAGMA max_page_count = ${pages + 3}`);
      await assert.rejects(app.store.replaceAll(await syntheticRows(3000, NOW)), /full/);
      app.db.exec("PRAGMA max_page_count = 1000000");
      assert.deepEqual(sorted(await app.store.snapshot()), before);
      await app.run((l) => l.createTransaction(body("이어서"), "k"));
      app.close();
    });

    test(name + "an app killed in the middle of a restore opens with the old rows", async () => {
      const file = newFile();
      let app = openLedger(kind, file, { engine, clock });
      await app.store.replaceAll(await syntheticRows(200, NOW));
      const before = sorted(await app.store.snapshot());
      app.close();
      const child = spawnSync(process.execPath, [__filename, "die", kind, file, engine], { timeout: 30000 });
      assert.notEqual(child.status, 0);
      assert.ok(fs.statSync(file + "-journal").size > 0, "the kill must leave an unfinished transaction");
      app = openLedger(kind, file, { engine, clock });
      assert.deepEqual(sorted(await app.store.snapshot()), before);
      app.close();
    });
  }
}

test("a commit that succeeds but reports an error: memory hides the row until restart, direct SQL does not", async () => {
  for (const kind of KINDS) {
    const file = newFile();
    const app = openLedger(kind, file, { clock });
    await app.store.replaceAll(await syntheticRows(50, NOW));
    const exec = app.db.exec.bind(app.db);
    app.db.exec = (sql) => {
      exec(sql);
      if (sql === "COMMIT") { app.db.exec = exec; throw new Error("answer lost"); }
    };
    await assert.rejects(app.run((l) => l.createTransaction(body("응답 유실"), "k")), /answer lost/);
    const has = async (a) => (await a.store.snapshot()).some((r) => r.value.title === "응답 유실");
    const shown = await has(app);
    app.close();
    const again = openLedger(kind, file, { clock });
    assert.equal(await has(again), true);
    assert.equal(shown, kind !== "memory");
    again.close();
  }
});

test("indexed: today's file needs no conversion, and today's app still reads it afterwards", async () => {
  const file = newFile();
  let app = openLedger("memory", file, { clock });
  await app.store.replaceAll(await syntheticRows(500, NOW));
  const before = sorted(await app.store.snapshot());
  app.close();
  app = openLedger("indexed", file, { clock });
  assert.deepEqual(sorted(await app.store.snapshot()), before);
  await app.run((l) => l.createTransaction(body("새 방식"), "k"));
  const after = sorted(await app.store.snapshot());
  const today = plain(await app.run((l) => l.todayBudget()));
  app.close();
  app = openLedger("memory", file, { clock }); // rollback: the old app opens the same file, indexes and all
  assert.deepEqual(plain(await app.run((l) => l.todayBudget())), today);
  assert.equal(sorted(await app.store.snapshot()).filter((r) => r.col === "transactions").length, after.filter((r) => r.col === "transactions").length);
  await app.run((l) => l.createTransaction(body("되돌린 앱"), "k2"));
  app.close();
});

test("columns: conversion is lossless both ways, but today's app cannot see converted records", async () => {
  const file = newFile();
  let app = openLedger("memory", file, { clock });
  await app.store.replaceAll(await syntheticRows(500, NOW));
  const before = sorted(await app.store.snapshot());
  app.close();
  // Forward: one transaction moves the transactions out of `rows`.
  app = openLedger("columns", file, { clock });
  const convert = (fail) => app.store.run((s) => {
    const rows = s.q("SELECT id, json FROM rows WHERE col = 'transactions'").all();
    rows.forEach((r, i) => { if (fail && i === 250) throw new Error("stopped"); s.put("transactions", r.id, JSON.parse(r.json)); });
    s.db.exec("DELETE FROM rows WHERE col = 'transactions'");
  });
  await assert.rejects(convert(true), /stopped/);
  assert.equal(app.db.prepare("SELECT COUNT(*) n FROM tx").get().n, 0);
  await convert(false);
  assert.deepEqual(sorted(await app.store.snapshot()), before);
  app.close();
  app = openLedger("memory", file, { clock });
  assert.equal((await app.store.snapshot()).filter((r) => r.col === "transactions").length, 0);
  // Back: needs its own step before the old app may run.
  inTransaction(app.db, () => app.db.exec("INSERT INTO rows SELECT 'transactions', id, json FROM tx; DELETE FROM tx"));
  app.close();
  app = openLedger("memory", file, { clock });
  assert.deepEqual(sorted(await app.store.snapshot()), before);
  app.close();
});

test("a 3.0 TJL3 backup restores into every design and comes back out unchanged", async () => {
  const names = ["@noble/ciphers/aes.js", "@noble/hashes/pbkdf2.js", "@noble/hashes/sha2.js", "@noble/hashes/utils.js"];
  const backup = loadTs("local/backup.ts", Object.fromEntries(names.map((m) => [m, require(m)])));
  const tools = {
    random: async (k) => new Uint8Array(crypto.randomBytes(k)),
    sha256: async (d) => new Uint8Array(crypto.createHash("sha256").update(d).digest()),
    pbkdf2: async (p, s, c, l) => new Uint8Array(crypto.pbkdf2Sync(Buffer.from(p), Buffer.from(s), c, l, "sha256")),
  };
  const password = "3.0 backup password"; // the public test fixture's password (test/local-backup.test.cjs)
  const rows = await backup.unsealBackup(new Uint8Array(fs.readFileSync(path.join(__dirname, "../../test/fixtures/backup-3.0-tjl3.tjl"))), password, tools);
  for (const kind of KINDS) {
    const app = openLedger(kind, newFile(), { clock });
    await app.store.replaceAll(rows);
    const out = plain(await app.store.snapshot());
    assert.deepEqual(sorted(out), sorted(rows), kind);
    const again = await backup.unsealBackup(await backup.sealBackup(out, password, tools), password, tools);
    assert.deepEqual(sorted(again), sorted(rows), kind);
    app.close();
  }
});

test("rolling back twice after a full disk hides the real error (expo-sqlite withTransactionAsync does this)", () => {
  const db = openDb(newFile());
  db.exec("CREATE TABLE t (a); PRAGMA max_page_count = 3; PRAGMA cache_size = 1");
  db.exec("BEGIN");
  let first;
  try { for (let i = 0; i < 100; i++) db.prepare("INSERT INTO t VALUES (?)").run("x".repeat(3000)); } catch (e) { first = e; }
  assert.match(first.message, /full/);
  // Recorded, not required: whether SQLite already ended the transaction depends on where it ran out of space.
  console.log("# transaction still open after SQLITE_FULL:", db.isTransaction);
  if (db.isTransaction) db.exec("ROLLBACK");
  assert.throws(() => db.exec("ROLLBACK"), /no transaction is active/);
  db.close();
});
