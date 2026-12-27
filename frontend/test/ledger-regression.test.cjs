// Regression tests for the on-device ledger (#509): Seoul day and payday edges, automatic postings that must
// happen once, concurrent requests, and failed saves. They compare the rows actually stored, not only the answers.
// Rules: docs/policies.md §1·§2·§4·§11, docs/API.md "고정지출 자동 기록", docs/decisions/2026-12-16-serverless-v3.md.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { loadTs } = require("./helpers/load-ts.cjs");

const { Store, MemoryPersistence } = loadTs("local/store.ts");
const { openLedger } = require("./helpers/ledger.cjs");
const policy = (name) =>
  JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../tests/policy", name + ".json"), "utf8"));
const at = (s) => Date.parse(s + "+09:00");
const plain = (v) => JSON.parse(JSON.stringify(v));

/** A ledger on a fixed clock. reopen() is an app restart: new memory, same saved rows and clock. */
function setup(now) {
  const clock = { now: at(now) };
  const disk = new MemoryPersistence();
  const open = () => {
    const store = new Store(disk);
    const { run } = openLedger(store, () => clock.now);
    return { store, run };
  };
  return { ...open(), reopen: open, clock, disk, go: (s) => (clock.now = at(s)) };
}
const saveBudget = (run, body) =>
  run(ledger => ledger.putSettings({ balance: 1000000, payday: 25, incomeAmount: 0, ...body }));
/** Saved rows of one collection. */
const saved = (disk, col) =>
  plain([...disk.rows].filter(([k]) => k.startsWith(col + "\u0000")).map(([, v]) => v));
const everything = (disk) => plain([...disk.rows].sort(([a], [b]) => (a < b ? -1 : 1)));
const inMemory = async (store) =>
  plain((await store.snapshot()).map((r) => [r.col + "\u0000" + r.id, r.value]).sort(([a], [b]) => (a < b ? -1 : 1)));
/** What is in memory must be exactly what was saved. */
async function assertSynced(store, disk) {
  assert.deepEqual(await inMemory(store), everything(disk));
}
const RENT = { name: "월세", amount: 300000, day: 15 };

// ---- day and payday edges ----

test("the day changes at Seoul midnight: 14:59:59.999Z is still today, 15:00Z is tomorrow", async () => {
  const { run, go, clock, disk } = setup("2026-10-13T09:00:00");
  await saveBudget(run);
  const [food] = await run(ledger => ledger.listCategories("EXPENSE"));
  go("2026-10-13T23:59:59.999");
  assert.equal(new Date(clock.now).toISOString(), "2026-10-13T14:59:59.999Z");
  await run(ledger => ledger.createTransaction({ type: "EXPENSE", amount: 12000, categoryId: food.id, title: "야식" }));
  const before = await run(ledger => ledger.todayBudget());
  assert.equal(before.todaySpent, 12000);
  assert.equal(before.daysLeft, 13); // 10-13 .. 10-25 (10-25 is a Sunday, so payday is 10-26)

  clock.now += 1;
  const after = await run(ledger => ledger.todayBudget());
  assert.equal(after.todaySpent, 0);
  assert.equal(after.weekSpent, 12000);
  assert.equal(after.daysLeft, 12);
  assert.equal(after.estimatedBalance, before.estimatedBalance);
  assert.deepEqual(saved(disk, "dailyBudgets"), [
    { date: "2026-10-13", dailyBudget: before.dailyBudget },
    { date: "2026-10-14", dailyBudget: after.dailyBudget },
  ]);
  const day = async (d) => (await run(ledger => ledger.listTransactions({ from: d, to: d }))).items.length;
  assert.deepEqual([await day("2026-10-13"), await day("2026-10-14")], [1, 0]);
});

test("the daily budget keeps one row a day, with the day's last value", async () => {
  const { run, disk } = setup("2026-10-13T09:00:00");
  await saveBudget(run);
  await run(ledger => ledger.todayBudget());
  await saveBudget(run, { balance: 500000 });
  const last = await run(ledger => ledger.todayBudget());
  assert.deepEqual(saved(disk, "dailyBudgets"), [{ date: "2026-10-13", dailyBudget: last.dailyBudget }]);
});

test("a fixed expense is recorded at 00:00 of its day, not a moment earlier", async () => {
  const { run, go, clock, disk } = setup("2026-10-13T09:00:00");
  await saveBudget(run, { fixedExpenses: [RENT] });
  go("2026-10-14T23:59:59.999");
  const before = await run(ledger => ledger.todayBudget());
  assert.equal(before.reservedFixed, 300000);
  assert.deepEqual(saved(disk, "transactions"), []);
  assert.deepEqual(saved(disk, "postings"), []);

  clock.now += 1;
  const after = await run(ledger => ledger.todayBudget());
  assert.equal(after.reservedFixed, 0);
  assert.equal(after.estimatedBalance, 700000);
  assert.equal(after.remaining, before.remaining); // held money became a record; nothing left the budget twice
  assert.equal(after.todaySpent, 0);
  const [row] = saved(disk, "transactions");
  assert.equal(row.occurredAt, at("2026-10-15T00:00:00"));
  assert.deepEqual([row.title, row.amount, row.type, row.fromFixed, row.memo], ["월세", 300000, "EXPENSE", true, "고정지출 자동 기록"]);
  const other = (await run(ledger => ledger.listCategories("EXPENSE"))).find((c) => c.name === "기타");
  assert.equal(row.categoryId, other.id);
  const [posting] = saved(disk, "postings");
  assert.equal(posting.transactionId, row.id);
  assert.equal(posting.postingKey.slice(0, 11), "2026-10-15:");
});

test("a fixed expense due on the day the balance was entered is deducted from that balance", async () => {
  const { run, clock, disk } = setup("2026-10-15T10:30:00");
  await saveBudget(run, { fixedExpenses: [RENT] });
  const today = await run(ledger => ledger.todayBudget());
  assert.equal(saved(disk, "transactions")[0].occurredAt, clock.now + 1);
  assert.equal(today.estimatedBalance, 700000);
});

test("fixed expenses on the 31st use the last day of short months, once a month", async () => {
  const { run, go, disk } = setup("2027-01-30T12:00:00");
  await saveBudget(run, { fixedExpenses: [{ name: "보험", amount: 1000, day: 31 }] });
  go("2027-04-30T00:00:00");
  await run(ledger => ledger.todayBudget());
  assert.deepEqual(
    saved(disk, "transactions").map((t) => t.occurredAt),
    ["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30"].map((d) => at(d + "T00:00:00")),
  );
});

test("payday income appears at 00:00 of the moved payday and starts a new cycle", async () => {
  // 2026-12-25 is a holiday and 26·27 a weekend, so the 25th moves to Monday 12-28 (policies §1).
  const { run, go, clock, disk } = setup("2026-12-10T12:00:00");
  await saveBudget(run, { balance: 300000, incomeAmount: 2500000 });
  go("2026-12-27T23:59:59.999");
  const before = await run(ledger => ledger.todayBudget());
  assert.equal(before.daysLeft, 1);
  assert.equal(before.nextPayday, "2026-12-28");
  assert.equal(before.estimatedBalance, 300000);
  assert.deepEqual(saved(disk, "transactions"), []);

  clock.now += 1;
  const after = await run(ledger => ledger.todayBudget());
  assert.equal(after.nextPayday, "2027-01-25");
  assert.equal(after.daysLeft, 28);
  assert.equal(after.estimatedBalance, 2800000);
  const [row] = saved(disk, "transactions");
  assert.equal(row.occurredAt, at("2026-12-28T00:00:00"));
  assert.deepEqual([row.type, row.amount, row.title, row.memo, row.fromFixed], ["INCOME", 2500000, "월 수입", "수입일 자동 기록", false]);
  assert.equal(disk.rows.get("single\u0000settings").incomePostedOn, "2026-12-28");
});

// ---- policy examples against the saved rows ----

for (const c of policy("income").cases) {
  test("§11 저장된 행: " + c.name, async () => {
    const { run, go, disk, store, reopen } = setup(c.start + "T12:00:00");
    await saveBudget(run, c.settings);
    const income = (await run(ledger => ledger.listCategories("INCOME"))).find((x) => x.name === "급여");
    for (const m of c.manual ?? []) {
      go(m.date + "T12:00:00");
      await run(ledger => ledger.createTransaction({ type: "INCOME", amount: m.amount, categoryId: income.id, title: "월급" }));
    }
    for (const day of [...(c.visits ?? []), c.date]) {
      go(day + "T12:00:00");
      await run(ledger => ledger.todayBudget());
    }
    if (c.deleteAuto) for (const t of saved(disk, "transactions")) await run(ledger => ledger.deleteTransaction(t.id));
    // Every later read, and a restart, must leave the same rows.
    const range = { from: c.start, to: c.date };
    const next = reopen();
    for (const a of [run, next.run])
      for (const read of [ledger => ledger.todayBudget(), ledger => ledger.listTransactions(range), ledger => ledger.summary(range), ledger => ledger.seedMoney()]) await a(read);
    const rows = saved(disk, "transactions");
    const manual = new Set((c.manual ?? []).map((m) => at(m.date + "T12:00:00")));
    assert.deepEqual(
      rows.map((t) => [t.type, t.amount, t.occurredAt]).sort((a, b) => a[2] - b[2]),
      c.incomes.map((i) => ["INCOME", i.amount, manual.has(at(i.date + "T12:00:00")) ? at(i.date + "T12:00:00") : at(i.date + "T00:00:00")]),
    );
    for (const t of rows) assert.equal(t.categoryId, income.id);
    assert.equal((await next.run(ledger => ledger.todayBudget())).estimatedBalance, c.estimatedBalance);
    await assertSynced(store, disk);
    await assertSynced(next.store, disk);
  });
}

// ---- automatic postings happen once ----

test("two fixed expenses with the same name, day and amount are both recorded, once each", async () => {
  const { run, go, disk, reopen } = setup("2026-10-13T09:00:00");
  await saveBudget(run, { fixedExpenses: [RENT, RENT] });
  go("2026-10-15T08:00:00");
  await run(ledger => ledger.todayBudget());
  await reopen().run(ledger => ledger.todayBudget());
  assert.equal(saved(disk, "transactions").length, 2);
  const postings = saved(disk, "postings");
  assert.equal(new Set(postings.map((p) => p.postingKey)).size, 2);
  assert.equal(new Set(postings.map((p) => p.transactionId)).size, 2);
});

test("saving the budget again, or renaming and repricing an item, does not record the same day twice", async () => {
  const { run, go, disk } = setup("2026-10-13T09:00:00");
  await saveBudget(run, { fixedExpenses: [RENT] });
  const balanceAt = "2026-10-13T09:00:00+09:00";
  go("2026-10-15T08:00:00");
  await run(ledger => ledger.todayBudget());
  const first = saved(disk, "transactions");
  await saveBudget(run, { balanceAt, fixedExpenses: [RENT] });
  await run(ledger => ledger.todayBudget());
  await saveBudget(run, { balanceAt, fixedExpenses: [{ ...RENT, name: "월세(새 집)", amount: 350000 }] });
  const today = await run(ledger => ledger.todayBudget());
  assert.deepEqual(saved(disk, "transactions"), first);
  assert.equal(today.estimatedBalance, 700000);
});

test("one manual entry stands in for one fixed expense only", async () => {
  const { run, go, disk } = setup("2026-10-13T09:00:00");
  await saveBudget(run, { fixedExpenses: [RENT, RENT] });
  const [food] = await run(ledger => ledger.listCategories("EXPENSE"));
  go("2026-10-15T08:00:00");
  const manual = await run(ledger => ledger.createTransaction({ type: "EXPENSE", amount: 300000, categoryId: food.id, title: "월세" }));
  await run(ledger => ledger.todayBudget());
  await run(ledger => ledger.todayBudget());
  const rows = saved(disk, "transactions");
  assert.deepEqual(rows.map((t) => t.fromFixed).sort(), [false, true]);
  assert.deepEqual(saved(disk, "postings").map((p) => p.transactionId).sort(), rows.map((t) => t.id).sort());
  assert.ok(rows.some((t) => t.id === manual.id && !t.fromFixed));
});

test("a deleted automatic record stays deleted after a restart", async () => {
  const { run, go, disk, reopen } = setup("2026-10-13T09:00:00");
  await saveBudget(run, { fixedExpenses: [RENT] });
  go("2026-10-15T08:00:00");
  await run(ledger => ledger.todayBudget());
  await run(ledger => ledger.deleteTransaction(saved(disk, "transactions")[0].id));
  const next = reopen();
  assert.equal((await next.run(ledger => ledger.todayBudget())).estimatedBalance, 1000000);
  assert.deepEqual(saved(disk, "transactions"), []);
});

// ---- concurrent requests ----

test("screens that open together after payday record income and fixed expenses once", async () => {
  const { run, go, disk, store } = setup("2026-11-20T12:00:00");
  await saveBudget(run, { payday: 1, incomeAmount: 2500000, fixedExpenses: [{ ...RENT, day: 1 }] });
  go("2026-12-01T00:00:00");
  const range = { from: "2026-12-01", to: "2026-12-01" };
  const [today, list, summary, seed, again] = await Promise.all([
    run(ledger => ledger.todayBudget()), run(ledger => ledger.listTransactions(range)), run(ledger => ledger.summary(range)),
    run(ledger => ledger.seedMoney()), run(ledger => ledger.todayBudget()),
  ]);
  assert.deepEqual(saved(disk, "transactions").map((t) => [t.type, t.amount]).sort(), [["EXPENSE", 300000], ["INCOME", 2500000]]);
  assert.equal(saved(disk, "postings").length, 1);
  assert.equal(today.estimatedBalance, 3200000);
  assert.deepEqual(again, today);
  assert.equal(list.items.length, 2);
  assert.deepEqual([summary.incomeTotal, summary.expenseTotal], [2500000, 300000]);
  assert.ok(seed);
  await assertSynced(store, disk);
});

test("concurrent writes are applied one after another: unique ids, and one row for one request key", async () => {
  const { run, go, disk, store } = setup("2026-10-13T09:00:00");
  await saveBudget(run);
  go("2026-10-13T12:00:00"); // §2 counts records after the balance time, not at that same instant
  const [food] = await run(ledger => ledger.listCategories("EXPENSE"));
  const body = { type: "EXPENSE", amount: 1000, categoryId: food.id, title: "커피" };
  const made = await Promise.all([
    ...Array.from({ length: 10 }, (_, i) => run(ledger => ledger.createTransaction(body, "key-" + i))),
    ...Array.from({ length: 5 }, () => run(ledger => ledger.createTransaction(body, "same-key"))),
  ]);
  assert.equal(new Set(made.map((t) => t.id)).size, 11);
  assert.equal(saved(disk, "transactions").length, 11);
  assert.equal((await run(ledger => ledger.todayBudget())).estimatedBalance, 989000);
  await assertSynced(store, disk);
});

test("a request waiting behind a slow save is dated when it runs, after midnight", async () => {
  const { run, go, disk } = setup("2026-10-14T09:00:00");
  await saveBudget(run, { fixedExpenses: [RENT] });
  go("2026-10-14T23:59:59.999");
  const save = disk.save.bind(disk);
  let release;
  const held = new Promise((r) => (release = r));
  let reached;
  const saving = new Promise((r) => (reached = r));
  disk.save = async (changes) => {
    disk.save = save;
    reached();
    await held;
    return save(changes);
  };
  const [food] = await run(ledger => ledger.listCategories("EXPENSE"));
  const slow = run(ledger => ledger.createTransaction({ type: "EXPENSE", amount: 5000, categoryId: food.id, title: "야식" }));
  const waiting = run(ledger => ledger.todayBudget());
  await saving;
  go("2026-10-15T00:00:00");
  release();
  assert.equal((await slow).occurredAt, "2026-10-14T23:59:59.999+09:00");
  const today = await waiting;
  assert.equal(today.todaySpent, 0);
  assert.equal(today.estimatedBalance, 695000);
  assert.deepEqual(saved(disk, "dailyBudgets").map((d) => d.date), ["2026-10-15"]);
});

// ---- failed saves ----

test("when saving automatic records fails, nothing stays in memory and the retry records them once", async () => {
  const { run, go, disk, store, reopen } = setup("2026-11-20T12:00:00");
  await saveBudget(run, { payday: 1, incomeAmount: 2500000, fixedExpenses: [{ ...RENT, day: 1 }] });
  const before = everything(disk);
  go("2026-12-02T09:00:00");
  disk.fail = true;
  await assert.rejects(run(ledger => ledger.todayBudget()), /save failed/);
  await assert.rejects(run(ledger => ledger.todayBudget()), /save failed/);
  assert.deepEqual(everything(disk), before);
  assert.deepEqual(await inMemory(store), before); // rows, id counters, incomePostedOn and postings are all undone

  // An app closed right after the failure starts from the same rows and records the same result as a retry.
  disk.fail = false;
  const retried = await run(ledger => ledger.todayBudget());
  const rows = everything(disk);
  await assertSynced(store, disk);
  assert.equal(retried.estimatedBalance, 3200000);
  assert.equal(saved(disk, "transactions").length, 2);
  disk.rows = new Map(plain(before));
  const next = reopen();
  assert.deepEqual(await next.run(ledger => ledger.todayBudget()), retried);
  assert.deepEqual(everything(disk), rows);
});

/** The real screen queries (service/recordQueries.ts) over the same saved rows and clock. */
function screens(t, disk, clock) {
  t.mock.method(Date, "now", () => clock.now);
  const warn = t.mock.method(console, "warn", () => {});
  const queries = loadTs("service/recordQueries.ts", {
    "./persist": { persistence: disk }, "react-native": { Platform: { OS: "android" } },
  });
  return { ...queries, warn };
}

test("history and analysis still open when automatic records cannot be saved, and record them once later", async (t) => {
  const { run, go, disk, clock } = setup("2026-11-20T12:00:00");
  await saveBudget(run, { payday: 1, incomeAmount: 2500000, fixedExpenses: [{ ...RENT, day: 1 }] });
  const [food] = await run(ledger => ledger.listCategories("EXPENSE"));
  go("2026-11-30T12:00:00");
  await run(ledger => ledger.createTransaction({ type: "EXPENSE", amount: 8000, categoryId: food.id, title: "점심" }));
  const before = everything(disk);
  go("2026-12-02T09:00:00");
  const { getTransactions, getAnalysis, warn } = screens(t, disk, clock);
  const range = { from: "2026-11-30", to: "2026-12-02" };
  disk.fail = true;
  assert.deepEqual(plain((await getTransactions(range)).items.map((i) => i.title)), ["점심"]);
  assert.equal((await getAnalysis(range)).expenseTotal, 8000);
  assert.deepEqual(everything(disk), before);
  assert.equal(warn.mock.callCount(), 2);
  assert.doesNotMatch(JSON.stringify(warn.mock.calls.map((c) => c.arguments)), /월세|점심|300000/); // no record contents in logs

  disk.fail = false;
  await Promise.all([getTransactions(range), getAnalysis(range), getTransactions(range)]);
  assert.deepEqual(plain((await getTransactions(range)).items.map((i) => i.title)).sort(), ["월 수입", "월세", "점심"].sort());
  assert.equal((await getAnalysis(range)).expenseTotal, 308000);
  assert.equal(saved(disk, "transactions").length, 3);
});

test("a save that reached storage but reported an error shows up without a restart, and a retry does not double it", async () => {
  const { run, disk, store } = setup("2026-10-13T09:00:00");
  await saveBudget(run);
  const [food] = await run(ledger => ledger.listCategories("EXPENSE"));
  const add = () => run(ledger => ledger.createTransaction({ type: "EXPENSE", amount: 1000, categoryId: food.id, title: "커피" }, "key"));
  const save = disk.save.bind(disk);
  disk.save = async (changes) => {
    await save(changes);
    disk.save = save;
    throw new Error("answer lost");
  };
  await assert.rejects(add(), /answer lost/);
  await assertSynced(store, disk);
  const again = await add();
  assert.deepEqual(saved(disk, "transactions").map((t) => t.id), [again.id]);
});

test("if storage cannot be read again after a failed save, the undone memory keeps working", async () => {
  const { run, disk, store } = setup("2026-10-13T09:00:00");
  await saveBudget(run);
  const before = everything(disk);
  const load = disk.load.bind(disk);
  disk.fail = true;
  disk.load = async () => { throw new Error("load failed"); };
  await assert.rejects(saveBudget(run, { balance: 5 }), /save failed/);
  assert.deepEqual(await inMemory(store), before);
  disk.fail = false;
  await saveBudget(run, { balance: 700000 });
  disk.load = load;
  await assertSynced(store, disk);
  assert.equal((await run(ledger => ledger.getSettings())).balance, 700000);
});

test("a failed save in the middle of concurrent requests undoes only that request", async () => {
  const { run, go, disk, store } = setup("2026-10-13T09:00:00");
  await saveBudget(run);
  go("2026-10-13T12:00:00");
  const [food] = await run(ledger => ledger.listCategories("EXPENSE"));
  const save = disk.save.bind(disk);
  let n = 0;
  disk.save = async (changes) => {
    if (++n === 2) throw new Error("disk full");
    return save(changes);
  };
  const add = (title) => run(ledger => ledger.createTransaction({ type: "EXPENSE", amount: 1000, categoryId: food.id, title }, title));
  const results = await Promise.allSettled(["하나", "둘", "셋"].map(add));
  assert.deepEqual(results.map((r) => r.status), ["fulfilled", "rejected", "fulfilled"]);
  assert.deepEqual(saved(disk, "transactions").map((t) => t.title), ["하나", "셋"]);
  await assertSynced(store, disk);
  await add("둘"); // the same request key is free again because the failed row was undone
  await add("둘");
  assert.deepEqual(saved(disk, "transactions").map((t) => t.title), ["하나", "셋", "둘"]);
  assert.equal((await run(ledger => ledger.todayBudget())).estimatedBalance, 997000);
});

test("failed edits and deletes put the previous row back", async () => {
  const { run, disk, store } = setup("2026-10-13T09:00:00");
  const [food] = await run(ledger => ledger.listCategories("EXPENSE"));
  const t = await run(ledger => ledger.createTransaction({ type: "EXPENSE", amount: 8000, categoryId: food.id, title: "점심" }));
  const before = everything(disk);
  disk.fail = true;
  await assert.rejects(run(ledger => ledger.updateTransaction(t.id, { amount: 1, title: "바뀜" })), /save failed/);
  await assert.rejects(run(ledger => ledger.deleteTransaction(t.id)), /save failed/);
  await assert.rejects(run(ledger => ledger.deleteCategory(food.id)), /save failed/); // moves the row, then deletes
  await assert.rejects(store.wipe(), /save failed/);
  disk.fail = false;
  assert.deepEqual(await run(ledger => ledger.getTransaction(t.id)), t);
  assert.deepEqual(everything(disk), before);
  assert.deepEqual(await inMemory(store), before);
});

test("a rejected request saves nothing, even when it recorded due items first", async () => {
  const { run, go, disk, store } = setup("2026-10-13T09:00:00");
  await saveBudget(run, { fixedExpenses: [RENT] });
  const before = everything(disk);
  go("2026-10-15T09:00:00");
  await assert.rejects(run(ledger => ledger.transferSeed({ amount: 999999999 })), (e) => e.code === "VALIDATION_FAILED");
  assert.deepEqual(everything(disk), before);
  assert.deepEqual(await inMemory(store), before);
  await run(ledger => ledger.todayBudget());
  assert.equal(saved(disk, "transactions").length, 1);
});

test("a failed first load is retried instead of starting an empty ledger over saved data", async () => {
  const { run, disk, reopen } = setup("2026-10-13T09:00:00");
  await saveBudget(run);
  const before = everything(disk);
  const load = disk.load.bind(disk);
  disk.load = async () => {
    disk.load = load;
    throw new Error("load failed");
  };
  const next = reopen();
  await assert.rejects(next.run(ledger => ledger.me()), /load failed/);
  assert.deepEqual(everything(disk), before);
  assert.equal((await next.run(ledger => ledger.me())).onboarded, true);
  assert.equal((await next.run(ledger => ledger.getSettings())).balance, 1000000);
});
