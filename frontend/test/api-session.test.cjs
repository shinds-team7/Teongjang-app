// Runs the real src/service/api/client.ts against the real on-device ledger (memory storage instead of SQLite).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTs } = require("./helpers/load-ts.cjs");

function loadClient({ failSave = false, disk } = {}) {
  const rows = [];
  const persistence = {
    async load() { return rows.slice(); },
    async save(changes) { if (failSave) throw new Error("disk full"); rows.push(...changes); },
    async clear() { rows.length = 0; },
  };
  const local = loadTs("local/index.ts", { "./persist": { persistence: disk ?? persistence } });
  const modules = { "@/local": local, "react-native": { Platform: { OS: "android" } } };
  const client = loadTs("service/api/client.ts", modules);
  const service = (name) => loadTs("service/" + name + ".ts", { ...modules, "./api/client": client });
  return { ...client, ...service("profile"), ...service("recordQueries"),
    ...service("recordCommands"), ...service("budgetCommands"), LocalError: local.LocalError };

}

test("profile and categories retain the expected shapes", async () => {
  const { getProfile, getCategories } = loadClient();
  const me = await getProfile();
  assert.equal(me.onboarded, false);
  const categories = await getCategories();
  assert.equal(categories.length, 18);
});

test("ledger errors become ApiError with the server's code, message and fields", async () => {
  const { getTodayBudget, createTransaction, ApiError, errorText } = loadClient();
  await assert.rejects(getTodayBudget(), (e) => e instanceof ApiError && e.code === "BUDGET_NOT_SET");
  await assert.rejects(createTransaction({ type: "EXPENSE", amount: 0, categoryId: 1, title: "" }), (e) => {
    assert.ok(e instanceof ApiError);
    assert.equal(e.code, "VALIDATION_FAILED");
    assert.ok(Object.keys(e.fields).length > 0);
    assert.equal(errorText(e), e.message);
    return true;
  });
});

test("the update notice survives local error conversion", async () => {
  const { runOperation, LocalError } = loadClient();
  await assert.rejects(
    runOperation("paused", {}, async () => { throw new LocalError("UPDATING"); }),
    (e) => e.code === "UPDATING" && /업데이트 중/.test(e.message),
  );
});

test("a storage failure is reported as a readable error and logged without bodies", async () => {
  const { getProfile, ApiError, setApiErrorListener } = loadClient({ failSave: true });
  const logged = [];
  setApiErrorListener((f) => logged.push(f));
  await assert.rejects(getProfile(), (e) => e instanceof ApiError && e.code === "STORAGE" && /기기에 저장된 기록/.test(e.message));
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

test("direct today budget matches ledger data and persisted changes after a failed save", async (t) => {
  t.mock.method(Date, "now", () => Date.parse("2026-12-26T12:00:00+09:00"));
  const { MemoryPersistence } = loadTs("local/store.ts");
  const disk = new MemoryPersistence();
  const direct = loadClient({ disk });
  await assert.rejects(direct.getTodayBudget(), { code: "BUDGET_NOT_SET" });
  await direct.saveBudgetSettings({ balance: 100000, payday: 25, incomeAmount: 0 });
  const before = await disk.load();
  const reference = new MemoryPersistence();
  await reference.save(before);
  const { openLedger } = require("./helpers/ledger.cjs");
  const { Store } = loadTs("local/store.ts");
  const expected = await openLedger(new Store(reference)).run(l => l.todayBudget());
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
