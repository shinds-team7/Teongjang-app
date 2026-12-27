const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTs } = require("./helpers/load-ts.cjs");
const { openLedger } = require("./helpers/ledger.cjs");
const { Store, MemoryPersistence } = loadTs("local/store.ts");
const { reportFacts, selectedFact } = loadTs("service/reportFacts.ts");

test("report compares ledger categories by id, including spending that disappeared", async () => {
  const { run } = openLedger(new Store(new MemoryPersistence()), () => Date.parse("2026-12-15T12:00:00+09:00"));
  await run(l => l.me());
  for (const [date, categoryId, amount] of [["2026-11-04", 1, 13000], ["2026-12-04", 2, 4500]]) {
    await run(l => l.createTransaction({ type: "EXPENSE", title: "점심", amount, categoryId, occurredAt: date + "T11:00:00+09:00" }));
  }
  const previous = await run(l => l.summary({ from: "2026-11-01", to: "2026-11-15" }));
  const current = await run(l => l.summary({ from: "2026-12-01", to: "2026-12-15" }));
  const { facts, total } = reportFacts(current, previous);
  assert.match(total, /8,500원 줄었어요/);
  assert.equal(facts.length, 2);
  assert.match(facts[0].text, /식비 지출은 13,000원에서 0원/);
  assert.match(facts[1].text, /카페 지출은 0원에서 4,500원/);
  assert.equal(reportFacts(current, current).facts.length, 0);
});

test("only an existing report choice can reach the screen", () => {
  assert.equal(selectedFact(" 2\n", 2), 1);
  for (const raw of ["0", "3", "01", "1번 8000원", "-1", "", "1.0"]) {
    assert.equal(selectedFact(raw, 2), undefined);
  }
});
