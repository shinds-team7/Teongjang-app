// Runs the real src/service/api/client.ts against the real on-device ledger (memory storage instead of SQLite).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTs } = require("./helpers/load-ts.cjs");

function loadClient({ failSave = false } = {}) {
  const rows = [];
  const persistence = {
    async load() { return rows.slice(); },
    async save(changes) { if (failSave) throw new Error("disk full"); rows.push(...changes); },
    async clear() { rows.length = 0; },
  };
  return loadTs("service/api/client.ts", { "./persist": { persistence }, "react-native": { Platform: { OS: "android" } } });
}

test("api() answers from the device ledger with the server's shapes", async () => {
  const { api } = loadClient();
  const me = await api("/me");
  assert.equal(me.onboarded, false);
  const categories = await api("/categories");
  assert.equal(categories.length, 18);
});

test("ledger errors become ApiError with the server's code, message and fields", async () => {
  const { api, ApiError, errorText } = loadClient();
  await assert.rejects(api("/budget/today"), (e) => e instanceof ApiError && e.code === "BUDGET_NOT_SET");
  await assert.rejects(api("/transactions", { method: "POST", body: { type: "EXPENSE", amount: 0, title: "" } }), (e) => {
    assert.ok(e instanceof ApiError);
    assert.equal(e.code, "VALIDATION_FAILED");
    assert.ok(Object.keys(e.fields).length > 0);
    assert.equal(errorText(e), e.message);
    return true;
  });
});

test("paused AI and PDF features say they are being updated", async () => {
  const { api } = loadClient();
  await assert.rejects(api("/chat/messages", { method: "POST", body: {} }), (e) => e.code === "UPDATING" && /업데이트 중/.test(e.message));
  await assert.rejects(api("/transactions/statement-import", { method: "POST" }), (e) => e.code === "UPDATING");
});

test("a storage failure is reported as a readable error and logged without bodies", async () => {
  const { api, ApiError, setApiErrorListener } = loadClient({ failSave: true });
  const logged = [];
  setApiErrorListener((f) => logged.push(f));
  await assert.rejects(api("/me"), (e) => e instanceof ApiError && e.code === "STORAGE" && /기기에 저장된 기록/.test(e.message));
  assert.equal(logged.length, 1);
  assert.equal(logged[0].path, "/me");
  assert.equal("body" in logged[0], false);
});

test("sessionGeneration changes when the ledger is reset", () => {
  const { bumpSession, sessionGeneration } = loadClient();
  const first = sessionGeneration();
  bumpSession();
  assert.notEqual(sessionGeneration(), first);
});

test("direct today budget matches routed data and persisted changes after a failed save", async (t) => {
  t.mock.method(Date, "now", () => Date.parse("2026-12-26T12:00:00+09:00"));
  const { MemoryPersistence } = loadTs("local/store.ts");
  const open = (persistence) => loadTs("service/api/client.ts", {
    "./persist": { persistence },
    "react-native": { Platform: { OS: "android" } },
  });
  const disk = new MemoryPersistence();
  const direct = open(disk);
  await assert.rejects(direct.getTodayBudget(), { code: "BUDGET_NOT_SET" });
  await direct.api("/budget/settings", {
    method: "PUT", body: { balance: 100000, payday: 25, incomeAmount: 0 },
  });
  const before = await disk.load();
  const reference = new MemoryPersistence();
  await reference.save(before);
  const expected = await open(reference).api("/budget/today");
  disk.fail = true;
  await assert.rejects(direct.getTodayBudget(), { code: "STORAGE" });
  assert.deepEqual(await disk.load(), before);
  disk.fail = false;
  // loadTs creates separate VM contexts with different object prototypes.
  assert.deepEqual(structuredClone(await direct.getTodayBudget()), structuredClone(expected));
  assert.deepEqual(await disk.load(), await reference.load());
});

test("direct profile wipe restores the profile after failure and clears all rows on retry", async () => {
  const { MemoryPersistence } = loadTs("local/store.ts");
  const disk = new MemoryPersistence();
  const profile = loadTs("service/profile.ts", {
    "./persist": { persistence: disk }, "react-native": { Platform: { OS: "android" } },
  });
  const user = await profile.getProfile();
  const rows = await disk.load();
  assert.ok(rows.length > 0);
  disk.fail = true;
  await assert.rejects(profile.wipeRecords(), { code: "STORAGE" });
  disk.fail = false;
  assert.deepEqual(await profile.getProfile(), user);
  assert.deepEqual(await disk.load(), rows);
  await profile.wipeRecords();
  assert.equal((await disk.load()).length, 0);
});
