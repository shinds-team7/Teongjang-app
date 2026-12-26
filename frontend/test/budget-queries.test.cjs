const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTs } = require("./helpers/load-ts.cjs");

test("budget queries match routes, including due postings, and isolate editable arrays", async (t) => {
  let now = Date.parse("2026-12-24T12:00:00+09:00");
  t.mock.method(Date, "now", () => now);
  const { MemoryPersistence, Store } = loadTs("local/store.ts");
  const { createRouter } = loadTs("local/router.ts");
  const original = new MemoryPersistence();
  const { handle } = createRouter(new Store(original));
  await handle("/budget/settings", { method: "PUT", body: {
    balance: 100000, payday: 25, incomeAmount: 300000,
    fixedExpenses: [{ name: "Rent", day: 25, amount: 50000 }],
  } });
  const disk = new MemoryPersistence();
  await disk.save(await original.load());
  now += 86400000;
  const queries = loadTs("service/budgetQueries.ts", {
    "./persist": { persistence: disk }, "react-native": { Platform: { OS: "android" } },
  });
  for (const [key, fn] of [
    ["settings", queries.getBudgetSettings],
    ["day-weights", queries.getDayWeights],
    ["seed-money", queries.getSeedMoney],
  ]) {
    const expected = await handle("/budget/" + key);
    const result = await fn();
    assert.deepEqual(structuredClone(result), expected);
    if (key === "day-weights") {
      result.weights[0] = 99;
      result.presets[0].weights[0] = 99;
    }
    if (key === "settings") result.fixedExpenses[0].amount = 0;
    assert.deepEqual(structuredClone(await fn()), expected);
  }
  assert.deepEqual(await disk.load(), await original.load());
});
