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
const { openLedger } = require("./helpers/ledger.cjs");
const random = async (n) => new Uint8Array(crypto.randomBytes(n));
const sha256 = async (d) => new Uint8Array(crypto.createHash("sha256").update(d).digest());
/** JavaScript only (the web, iOS and app builds without modules/backup-file). */
const js = { random, sha256 };
/** What modules/backup-file does on Android, with Node's own crypto standing in for javax.crypto. */
const native = {
  random, sha256,
  pbkdf2: async (p, s, c, l) => new Uint8Array(crypto.pbkdf2Sync(Buffer.from(p), Buffer.from(s), c, l, "sha256")),
  gcm: async (encrypt, key, nonce, aad, data) => {
    if (encrypt) {
      const c = crypto.createCipheriv("aes-256-gcm", key, nonce); c.setAAD(aad);
      return new Uint8Array(Buffer.concat([c.update(data), c.final(), c.getAuthTag()]));
    }
    try {
      const d = crypto.createDecipheriv("aes-256-gcm", key, nonce); d.setAAD(aad);
      d.setAuthTag(data.subarray(data.length - 16));
      return new Uint8Array(Buffer.concat([d.update(data.subarray(0, data.length - 16)), d.final()]));
    } catch { return null; }
  },
};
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
  const r = openLedger(store, () => Date.parse("2026-12-10T03:00:00Z"));
  await r.run(ledger => ledger.me());
  await r.run(ledger => ledger.createTransaction({ type: "EXPENSE", amount: 4500, categoryId: 1, title: "커피", occurredAt: "2026-12-10T11:00:00+09:00" }));
  return { store, r };
}

test("a backup restores every row into a fresh device", async () => {
  const { store } = await ledgerWithData();
  const rows = await store.snapshot();
  const file = await backup.sealBackup(rows, PASSWORD, js);
  const back = await backup.unsealBackup(file, PASSWORD, js);
  assert.equal(back.length, rows.length);
  assert.equal(backup.countTransactions(back), 1);

  const fresh = new Store(new MemoryPersistence());
  const r2 = openLedger(fresh, () => Date.parse("2026-12-10T03:00:00Z"));
  await r2.run(ledger => ledger.me());
  await fresh.replaceAll(back);
  const list = await r2.run(ledger => ledger.listTransactions({ from: "2026-12-01", to: "2026-12-31" }));
  assert.equal(list.items.length, 1);
  assert.equal(list.items[0].title, "커피");
  // New ids continue after the restored ones.
  const next = await r2.run(ledger => ledger.createTransaction({ type: "EXPENSE", amount: 1000, categoryId: 1, title: "버스", occurredAt: "2026-12-10T12:00:00+09:00" }));
  assert.notEqual(next.id, list.items[0].id);
});

test("a wrong password, a changed byte or another file is refused", async () => {
  const { store } = await ledgerWithData();
  const file = await backup.sealBackup(await store.snapshot(), PASSWORD, js);
  await assert.rejects(backup.unsealBackup(file, "wrong password!!", js), (e) => e.reason === "password");
  const changed = file.slice();
  changed[changed.length - 1] ^= 1;
  await assert.rejects(backup.unsealBackup(changed, PASSWORD, js), (e) => e.reason === "password");
  const other = file.slice();
  other[3] = 0x31; // "TJL1": the old device-ledger format
  await assert.rejects(backup.unsealBackup(other, PASSWORD, js), (e) => e.reason === "file");
  await assert.rejects(backup.unsealBackup(new Uint8Array(10), PASSWORD, js), (e) => e.reason === "file");
});

test("short passwords and foreign or repeated rows are refused", async () => {
  await assert.rejects(backup.sealBackup([], "short", js), (e) => e.reason === "password");
  assert.throws(() => backup.validateRows([{ col: "accounts", id: "1", value: {} }]), (e) => e.reason === "file");
  assert.throws(() => backup.validateRows([{ col: "transactions", id: "1", value: {} }, { col: "transactions", id: "1", value: {} }]));
  assert.throws(() => backup.validateRows([{ col: "transactions", id: "1", value: "text" }]));
  // A file without a profile is not a ledger backup.
  const file = await backup.sealBackup([{ col: "transactions", id: "1", value: {} }], PASSWORD, js);
  await assert.rejects(backup.unsealBackup(file, PASSWORD, js), (e) => e.reason === "file");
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
  const file = await backup.sealBackup(await store.snapshot(), PASSWORD, js);
  await assert.rejects(backup.unsealBackup(file, "wrong-password-1", js));
  file[file.length - 1] ^= 1;
  await assert.rejects(backup.unsealBackup(file, PASSWORD, js));
  await assert.rejects(store.replaceAll([], () => false));
  assert.equal(JSON.stringify(await store.snapshot()), before);
});

const fs = require("node:fs");
const path = require("node:path");

test("a TJL3 file made by 3.0 still opens, with the JavaScript and the native crypto", async () => {
  const file = new Uint8Array(fs.readFileSync(path.join(__dirname, "fixtures/backup-3.0-tjl3.tjl")));
  assert.equal(backup.backupKind(file), "locked");
  for (const tools of [js, native]) {
    const rows = await backup.unsealBackup(file, "3.0 backup password", tools);
    assert.equal(backup.countTransactions(rows), 2);
    const titles = rows.filter(r => r.col === "transactions").map(r => r.value.title).sort();
    assert.deepEqual(titles, ["월급", "커피"]);
    await assert.rejects(backup.unsealBackup(file, "3.0 backup passwore", tools), e => e.reason === "password");
  }
});

test("native and JavaScript crypto make the same TJL3 bytes, so either side opens the other's files", async () => {
  const { store } = await ledgerWithData();
  const rows = await store.snapshot();
  const fixed = async (n) => Uint8Array.from({ length: n }, (_, i) => (i * 29 + 3) & 255);
  const a = await backup.sealBackup(rows, "같은 암호 0123456789", { ...js, random: fixed });
  const b = await backup.sealBackup(rows, "같은 암호 0123456789", { ...native, random: fixed });
  assert.ok(Buffer.from(a).equals(Buffer.from(b)));
  assert.equal((await backup.unsealBackup(a, "같은 암호 0123456789", native)).length, rows.length);
  assert.equal((await backup.unsealBackup(b, "같은 암호 0123456789", js)).length, rows.length);
});

test("a backup without a password (TJP1) restores, and a damaged, cut or foreign file is refused", async () => {
  const { store } = await ledgerWithData();
  const rows = await store.snapshot();
  const file = await backup.sealBackup(rows, null, js);
  assert.equal(new TextDecoder().decode(file.slice(0, 4)), "TJP1");
  assert.equal(backup.backupKind(file), "open");
  assert.equal(JSON.stringify(await backup.openBackup(file, js)), JSON.stringify(rows));
  const changed = file.slice();
  changed[changed.length - 5] ^= 1;
  await assert.rejects(backup.openBackup(changed, js), e => e.reason === "damaged");
  await assert.rejects(backup.openBackup(file.slice(0, file.length - 10), js), e => e.reason === "damaged");
  // The hash only says the bytes are whole: the rows still go through every restore check.
  const json = new TextEncoder().encode(JSON.stringify({ v: 1, rows: [{ col: "transactions", id: "1", value: {} }] }));
  const forged = new Uint8Array([...new TextEncoder().encode("TJP1"), ...(await sha256(json)), ...json]);
  await assert.rejects(backup.openBackup(forged, js), e => e.reason === "file");
  // Each format opens only through its own reader.
  await assert.rejects(backup.unsealBackup(file, PASSWORD, js), e => e.reason === "file");
  const locked = await backup.sealBackup(rows, PASSWORD, js);
  await assert.rejects(backup.openBackup(locked, js), e => e.reason === "file");
  assert.equal(backup.backupKind(new TextEncoder().encode("hello, this is not a backup file at all....")), "unknown");
});

test("a wrong password on a TJL3 file is never read as a file without a password", async () => {
  const { store } = await ledgerWithData();
  const locked = await backup.sealBackup(await store.snapshot(), PASSWORD, native);
  assert.equal(backup.backupKind(locked), "locked");
  await assert.rejects(backup.unsealBackup(locked, "wrong password!!", native), e => e.reason === "password");
  await assert.rejects(backup.openBackup(locked, native), e => e.reason === "file");
});

async function bigLedger(n) {
  const store = new Store(new MemoryPersistence());
  const r = openLedger(store, () => Date.parse("2026-12-10T03:00:00Z"));
  await r.run(ledger => ledger.me());
  const base = Date.parse("2024-01-01T00:00:00Z");
  const snap = await store.snapshot();
  const tx = Array.from({ length: n }, (_, i) => ({ col: "transactions", id: String(i + 1), value: {
    id: i + 1, type: "EXPENSE", amount: 1000 + (i % 50000), categoryId: 1 + (i % 8), title: "스타벅스 강남역점 " + (i % 97),
    memo: i % 5 ? null : "메모 " + i, occurredAt: base + i * 1800000, source: i % 3 ? "MANUAL" : "NOTIFICATION", createdAt: base + i * 1800000,
  } }));
  await store.replaceAll(snap.filter(x => !(x.col === "seq" && x.id === "transactions")).concat(tx, [{ col: "seq", id: "transactions", value: n }]));
  return store;
}

test("100 to 30,000 transactions back up and restore with the same count, sum and settings", async () => {
  for (const n of [100, 1000, 10000, 30000]) {
    const store = await bigLedger(n);
    const rows = await store.snapshot();
    const sum = rs => rs.filter(r => r.col === "transactions").reduce((a, r) => a + r.value.amount, 0);
    const settings = rs => JSON.stringify(rs.filter(r => r.col === "single"));
    for (const [password, tools] of [[null, js], [PASSWORD, native]]) {
      const t0 = performance.now();
      const file = await backup.sealBackup(rows, password, tools);
      const t1 = performance.now();
      const back = password ? await backup.unsealBackup(file, password, tools) : await backup.openBackup(file, tools);
      const t2 = performance.now();
      assert.equal(backup.countTransactions(back), n);
      assert.equal(sum(back), sum(rows));
      assert.equal(settings(back), settings(rows));
      const fresh = new Store(new MemoryPersistence());
      await fresh.replaceAll(back);
      assert.equal((await fresh.snapshot()).length, rows.length);
      console.log(`  [PC Node] ${String(n).padStart(6)}건 ${password ? "암호" : "암호 없음"}: ${(file.length / 1e6).toFixed(2)}MB, 만들기 ${(t1 - t0).toFixed(0)}ms, 열기 ${(t2 - t1).toFixed(0)}ms`);
    }
  }
});
