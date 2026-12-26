const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTs } = require("./helpers/load-ts.cjs");

test("budget queries match ledger results, including due postings, and isolate editable arrays", async (t) => {
  let now = Date.parse("2026-12-24T12:00:00+09:00");
  t.mock.method(Date, "now", () => now);
  const { MemoryPersistence, Store } = loadTs("local/store.ts");
  const { openLedger } = require("./helpers/ledger.cjs");
  const original = new MemoryPersistence();
  const { run } = openLedger(new Store(original));
  await run(ledger => ledger.putSettings({
    balance: 100000, payday: 25, incomeAmount: 300000,
    fixedExpenses: [{ name: "Rent", day: 25, amount: 50000 }],
  }));
  const disk = new MemoryPersistence();
  await disk.save(await original.load());
  now += 86400000;
  const queries = loadTs("service/budgetQueries.ts", {
    "./persist": { persistence: disk }, "react-native": { Platform: { OS: "android" } },
  });
  for (const [key, fn, read] of [
    ["settings", queries.getBudgetSettings, ledger => ledger.getSettings()],
    ["day-weights", queries.getDayWeights, ledger => ledger.dayWeights()],
    ["seed-money", queries.getSeedMoney, ledger => ledger.seedMoney()],
  ]) {
    const expected = await run(read);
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

test("budget commands preserve settings and roll back rejected changes", async (t) => {
  t.mock.method(Date, "now", () => Date.parse("2026-12-24T12:00:00+09:00"));
  const { MemoryPersistence, Store } = loadTs("local/store.ts");
  const { openLedger } = require("./helpers/ledger.cjs");
  const disk = new MemoryPersistence();
  const commands = loadTs("service/budgetCommands.ts", {
    "./persist": { persistence: disk }, "react-native": { Platform: { OS: "android" } },
  });
  await commands.saveBudgetSettings({ balance: 100000, payday: 25, incomeAmount: 0 });
  await commands.saveDayWeights({ preset: "WEEKEND" });
  await commands.changeIncome({ payday: 26, incomeAmount: 50000, expectedPayday: 25, expectedIncomeAmount: 0 });
  await commands.setSeedTotal(500);
  const before = await disk.load();
  disk.fail = true;
  await assert.rejects(commands.transferSeed(1000), { code: "STORAGE" });
  assert.deepEqual(await disk.load(), before);
  disk.fail = false;
  await commands.transferSeed(1000);
  const { run } = openLedger(new Store(disk));
  assert.equal((await run(ledger => ledger.getSettings())).payday, 26);
  assert.equal((await run(ledger => ledger.dayWeights())).preset, "WEEKEND");
  assert.equal((await run(ledger => ledger.seedMoney())).total, 1500);
});
