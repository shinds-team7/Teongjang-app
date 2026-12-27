const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTs } = require("./helpers/load-ts.cjs");
const { openLedger } = require("./helpers/ledger.cjs");
const { Store, MemoryPersistence } = loadTs("local/store.ts");
const { dateOf, startOf, dayStartOfInstant } = loadTs("local/time.ts");

test("numeric Seoul midnight agrees with date conversion, including pre-epoch dates", () => {
  for (const day of ["1969-12-31", "1970-01-01", "2024-02-29", "2026-12-31"]) {
    for (const offset of [-1, 0, 1, 86399999, 86400000]) {
      const instant = startOf(day) + offset;
      assert.equal(dayStartOfInstant(instant), startOf(dateOf(instant)));
    }
  }
});

test("score and check-in agree across missing days, unsorted rows and past edits", async () => {
  const disk = new MemoryPersistence();
  const store = new Store(disk);
  const today = "2026-12-27";
  const day = "2026-12-26";
  const { run } = openLedger(store, () => startOf(today));
  const budget = (date, dailyBudget) => store.put("dailyBudgets", date, { date, dailyBudget });
  const spend = (id, occurredAt, amount, extra = {}) =>
    store.put("transactions", id, { id, type: "EXPENSE", occurredAt, amount, ...extra });

  await run(ledger => ledger.me());
  await store.run(() => {
    budget(today, 1);
    budget("2026-12-25", 100);
    budget("2026-12-24", 200);
    spend(1, startOf(today) - 1, 60);
    spend(2, startOf(today), 999);
    spend(3, startOf(day), 40);
    spend(4, startOf(day), 999, { fromFixed: true });
    spend(5, startOf(day), 999, { type: "INCOME" });
    spend(6, startOf(day) - 1, 101);
    store.put("coins", 99, { id: 99, reason: "ATTENDANCE", refKey: day });
  });
  const score = () => run(ledger => ledger.character());
  // +20, -50 (floor at zero), then +20 for exactly meeting the carried budget and +10 attendance.
  assert.deepEqual(await score(), { points: 30, delta: 30, peak: 30 });
  await store.run(() => spend(3, startOf(day), 41));
  assert.deepEqual(await score(), { points: 0, delta: 0, peak: 20 });
  disk.fail = true;
  await assert.rejects(store.run(() => store.delete("transactions", 3)), /save failed/);
  disk.fail = false;
  assert.equal((await score()).points, 0);
  await store.run(() => spend(3, startOf(day), 40));
  await run(ledger => ledger.checkIn());
  await run(ledger => ledger.checkIn());
  const bonuses = store.all("coins").filter(row => row.reason === "BUDGET_BONUS");
  assert.deepEqual(Array.from(bonuses, row => [row.refKey, row.amount]), [[day, 5]]);
  assert.equal((await score()).points, 30);
});

test("today's budget cannot earn yesterday's bonus, and an overspent day earns none", async () => {
  const today = "2026-12-27";
  for (const prior of [false, true]) {
    const store = new Store(new MemoryPersistence());
    const { run } = openLedger(store, () => startOf(today));
    await run(ledger => ledger.me());
    await store.run(() => {
      store.put("dailyBudgets", today, { date: today, dailyBudget: 5000 });
      if (prior) store.put("dailyBudgets", "2026-12-24", { date: "2026-12-24", dailyBudget: 100 });
      store.put("transactions", 1, {
        id: 1, type: "EXPENSE", occurredAt: startOf(today) - 1, amount: 101,
      });
    });
    await run(ledger => ledger.checkIn());
    assert.equal(store.all("coins").some(row => row.reason === "BUDGET_BONUS"), false);
  }
});
