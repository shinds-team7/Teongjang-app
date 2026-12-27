// The phone's real save code (src/local/persist.ts) on a real SQLite file, through a small stand-in for expo-sqlite.
// Encryption itself is not covered: node:sqlite has no SQLCipher, so the cipher check is answered by the stand-in.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { DatabaseSync } = require("node:sqlite");
const { loadTs } = require("./helpers/load-ts.cjs");

function setup(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const expo = {
    execAsync: async (sql) => db.exec(sql),
    runAsync: async (sql, ...args) => db.prepare(sql).run(...args),
    getAllAsync: async (sql) => db.prepare(sql).all(),
    getFirstAsync: async (sql) => (sql === "PRAGMA cipher_version" ? { cipher_version: "test" } : db.prepare(sql).get()),
    closeAsync: async () => {},
  };
  const keys = new Map();
  const { persistence } = loadTs("local/persist.ts", {
    "expo-crypto": { getRandomBytesAsync: async (n) => new Uint8Array(n).fill(7) },
    "expo-secure-store": { getItemAsync: async (k) => keys.get(k) ?? null, setItemAsync: async (k, v) => void keys.set(k, v) },
    "expo-sqlite": { openDatabaseAsync: async () => expo },
  });
  return { db, expo, persistence };
}
const row = (id, value) => ({ col: "transactions", id, value });
const plain = (v) => JSON.parse(JSON.stringify(v));

test("a full disk reports its own error, keeps the old rows and the next save works", async (t) => {
  const { db, persistence } = setup(t);
  await persistence.save([row("1", { title: "점심" })]);
  const before = plain(await persistence.load());
  const { page_count } = db.prepare("PRAGMA page_count").get();
  db.exec(`PRAGMA max_page_count = ${page_count + 2}`);
  const big = Array.from({ length: 200 }, (_, i) => row("big" + i, { title: "x".repeat(3000) }));
  await assert.rejects(persistence.save([row("1", null), ...big]), /full/);
  assert.equal(db.isTransaction, false);
  assert.deepEqual(plain(await persistence.load()), before);
  db.exec("PRAGMA max_page_count = 100000");
  await persistence.save([row("2", { title: "저녁" }), row("1", null)]);
  assert.deepEqual(plain(await persistence.load()), [row("2", { title: "저녁" })]);
});

test("a failed COMMIT is rolled back, so the next save can start", async (t) => {
  const { db, expo, persistence } = setup(t);
  await persistence.save([row("1", 1)]);
  const exec = expo.execAsync;
  expo.execAsync = async (sql) => {
    if (sql === "COMMIT") throw new Error("disk I/O error");
    return exec(sql);
  };
  await assert.rejects(persistence.save([row("2", 2)]), /disk I\/O error/);
  assert.equal(db.isTransaction, false);
  expo.execAsync = exec;
  await persistence.save([row("3", 3)]);
  assert.deepEqual(plain(await persistence.load()), [row("1", 1), row("3", 3)]);
});
