const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTs } = require("./helpers/load-ts.cjs");

test("record queries preserve filters, separate plans and return detached records", async (t) => {
  t.mock.method(Date, "now", () => Date.parse("2026-12-24T12:00:00+09:00"));
  const { MemoryPersistence, Store } = loadTs("local/store.ts");
  const { createRouter } = loadTs("local/router.ts");
  const disk = new MemoryPersistence();
  const { handle } = createRouter(new Store(disk));
  const [a, b] = await handle("/categories?type=EXPENSE");
  const body = { type: "EXPENSE", title: "Lunch", amount: 5000, categoryId: a.id };
  const tx = await handle("/transactions", { method: "POST", body });
  await handle("/transactions", { method: "POST", body: { ...body, categoryId: b.id } });
  await handle("/scheduled-expenses", { method: "POST", body: { ...body, date: "2026-12-25" } });
  const queries = loadTs("service/recordQueries.ts", {
    "./persist": { persistence: disk }, "react-native": { Platform: { OS: "android" } },
  });
  const dates = { from: "2026-12-24", to: "2026-12-25" };
  const summary = await handle("/analysis/summary?from=2026-12-24&to=2026-12-25");
  assert.deepEqual(structuredClone(await queries.getAnalysis(dates)), summary);
  const filtered = await queries.getTransactions({ ...dates, type: "EXPENSE", categoryId: a.id });
  assert.deepEqual(structuredClone(filtered.items), [tx]);
  assert.equal((await queries.getTransactions(dates)).items.length, 2);
  assert.equal((await queries.getPlans(dates)).items.length, 1);
  filtered.items[0].category.name = "changed";
  assert.deepEqual(structuredClone(await queries.getTransaction(tx.id)), tx);
  assert.equal((await queries.getCategories("EXPENSE"))[0].name, a.name);
  await assert.rejects(queries.getTransaction(99999), { code: "NOT_FOUND" });
});

test("record commands preserve retries and reassign transactions and plans when deleting a category", async (t) => {
  t.mock.method(Date, "now", () => Date.parse("2026-12-24T12:00:00+09:00"));
  const { MemoryPersistence, Store } = loadTs("local/store.ts");
  const { createRouter } = loadTs("local/router.ts");
  const disk = new MemoryPersistence();
  const commands = loadTs("service/recordCommands.ts", {
    "./persist": { persistence: disk }, "react-native": { Platform: { OS: "android" } },
  });
  const category = await commands.addCategory({ type: "EXPENSE", name: "Lunch", color: "#ffffff", icon: "food" });
  const body = { type: "EXPENSE", title: "Lunch", amount: 5000, categoryId: category.id };
  const tx = await commands.createTransaction(body, "retry-1");
  assert.equal((await commands.createTransaction(body, "retry-1")).id, tx.id);
  await commands.updateTransaction(tx.id, { amount: 6000 });
  const plan = await commands.createPlan({ ...body, date: "2026-12-25" });
  await commands.updatePlan(plan.id, { ...body, amount: 7000, date: "2026-12-25" });
  await commands.deleteCategory(category.id);
  const { handle } = createRouter(new Store(disk));
  const records = await handle("/transactions?from=2026-12-24&to=2026-12-25");
  const plans = await handle("/scheduled-expenses?from=2026-12-24&to=2026-12-25");
  assert.equal(records.items.length, 1);
  assert.equal(records.items[0].amount, 6000);
  assert.equal(plans.items[0].amount, 7000);
  assert.notEqual(records.items[0].category.id, category.id);
  assert.equal(plans.items[0].category.id, records.items[0].category.id);
});
