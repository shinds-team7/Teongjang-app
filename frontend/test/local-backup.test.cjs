// Backup file of the whole device ledger: round trip, wrong password, tampering, foreign rows (src/local/backup.ts).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { loadTs } = require("./helpers/load-ts.cjs");

const ext = {
  "@noble/ciphers/aes.js": require("@noble/ciphers/aes.js"),
  "@noble/hashes/pbkdf2.js": require("@noble/hashes/pbkdf2.js"),
  "@noble/hashes/sha2.js": require("@noble/hashes/sha2.js"),
  "@noble/hashes/utils.js": require("@noble/hashes/utils.js"),
};
const backup = loadTs("local/backup.ts", ext);
const { Store, MemoryPersistence } = loadTs("local/store.ts");
const { createRouter } = loadTs("local/router.ts");
const random = async (n) => new Uint8Array(crypto.randomBytes(n));
const PASSWORD = "test only password";

test("restore refuses missing category references and ids that could overwrite a restored transaction", async () => {
  const { store } = await ledgerWithData();
  const rows = await store.snapshot();
  backup.validateRestore(rows);
  for (const [col, id] of [["categories", "1"], ["seq", "transactions"], ["single", "profile"]]) {
    assert.throws(() => backup.validateRestore(rows.filter(r => r.col !== col || r.id !== id)), e => e.reason === "file");
  }
});

async function ledgerWithData() {
  const store = new Store(new MemoryPersistence());
  const r = createRouter(store, () => Date.parse("2026-12-10T03:00:00Z"));
  await r.handle("/me");
  await r.handle("/transactions", { method: "POST", body: { type: "EXPENSE", amount: 4500, categoryId: 1, title: "커피", occurredAt: "2026-12-10T11:00:00+09:00" } });
  return { store, r };
}

test("a backup restores every row into a fresh device", async () => {
  const { store } = await ledgerWithData();
  const rows = await store.snapshot();
  const file = await backup.sealBackup(rows, PASSWORD, random);
  const back = await backup.unsealBackup(file, PASSWORD);
  assert.equal(back.length, rows.length);
  assert.equal(backup.countTransactions(back), 1);

  const fresh = new Store(new MemoryPersistence());
  const r2 = createRouter(fresh, () => Date.parse("2026-12-10T03:00:00Z"));
  await r2.handle("/me");
  await fresh.replaceAll(back);
  const list = await r2.handle("/transactions?from=2026-12-01&to=2026-12-31");
  assert.equal(list.items.length, 1);
  assert.equal(list.items[0].title, "커피");
  // New ids continue after the restored ones.
  const next = await r2.handle("/transactions", { method: "POST", body: { type: "EXPENSE", amount: 1000, categoryId: 1, title: "버스", occurredAt: "2026-12-10T12:00:00+09:00" } });
  assert.notEqual(next.id, list.items[0].id);
});

test("a wrong password, a changed byte or another file is refused", async () => {
  const { store } = await ledgerWithData();
  const file = await backup.sealBackup(await store.snapshot(), PASSWORD, random);
  await assert.rejects(backup.unsealBackup(file, "wrong password!!"), (e) => e.reason === "password");
  const changed = file.slice();
  changed[changed.length - 1] ^= 1;
  await assert.rejects(backup.unsealBackup(changed, PASSWORD), (e) => e.reason === "password");
  const other = file.slice();
  other[3] = 0x31; // "TJL1": the old device-ledger format
  await assert.rejects(backup.unsealBackup(other, PASSWORD), (e) => e.reason === "file");
  await assert.rejects(backup.unsealBackup(new Uint8Array(10), PASSWORD), (e) => e.reason === "file");
});

test("short passwords and foreign or repeated rows are refused", async () => {
  await assert.rejects(backup.sealBackup([], "short", random), (e) => e.reason === "password");
  assert.throws(() => backup.validateRows([{ col: "accounts", id: "1", value: {} }]), (e) => e.reason === "file");
  assert.throws(() => backup.validateRows([{ col: "transactions", id: "1", value: {} }, { col: "transactions", id: "1", value: {} }]));
  assert.throws(() => backup.validateRows([{ col: "transactions", id: "1", value: "text" }]));
  // A file without a profile is not a ledger backup.
  const file = await backup.sealBackup([{ col: "transactions", id: "1", value: {} }], PASSWORD, random);
  await assert.rejects(backup.unsealBackup(file, PASSWORD), (e) => e.reason === "file");
});

test("restore compares the device with the backup and warns when newer records would be lost", async () => {
  const { store } = await ledgerWithData();
  const rows = await store.snapshot();
  const file = backup.backupSummary(rows);
  assert.equal(file.transactions, 1);
  assert.ok(file.categories > 0);
  assert.equal(typeof file.latest, "number");
  // Same records: nothing to lose.
  assert.equal(backup.restoreLosesRecent(file, file), false);
  // An empty device never warns.
  assert.equal(backup.restoreLosesRecent({ transactions: 0, categories: 0, latest: null }, file), false);
  // The device has a later record, or more records, than the file.
  assert.equal(backup.restoreLosesRecent({ ...file, latest: file.latest + 1 }, file), true);
  assert.equal(backup.restoreLosesRecent({ ...file, transactions: 2 }, file), true);
  assert.equal(backup.restoreLosesRecent(file, { transactions: 0, categories: 3, latest: null }), true);
  // An older device than the file is fine.
  assert.equal(backup.restoreLosesRecent({ ...file, latest: file.latest - 1 }, file), false);
  // Deleted rows (value null) are not counted.
  assert.equal(backup.backupSummary([...rows, { col: "transactions", id: 999, value: null }]).transactions, 1);
});

test("a refused backup file leaves the device ledger untouched", async () => {
  const { store } = await ledgerWithData();
  const before = JSON.stringify(await store.snapshot());
  const file = await backup.sealBackup(await store.snapshot(), PASSWORD, random);
  await assert.rejects(backup.unsealBackup(file, "wrong-password-1"));
  file[file.length - 1] ^= 1;
  await assert.rejects(backup.unsealBackup(file, PASSWORD));
  await assert.rejects(store.replaceAll([], () => false));
  assert.equal(JSON.stringify(await store.snapshot()), before);
});
