// The on-device budget rules must give the same results as the former server for every example in tests/policy.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { loadTs } = require("./helpers/load-ts.cjs");

const b = loadTs("local/budget.ts");
const policy = (name) =>
  JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../tests/policy", name + ".json"), "utf8"));
// "2026-10-13T12:30" is Seoul local time.
const at = (s) => Date.parse(s + (s.length === 16 ? ":00" : "") + "+09:00");
const plain = (v) => JSON.parse(JSON.stringify(v));

const budget = policy("budget");
for (const c of budget.payday) {
  test("§1 " + c.name, () => {
    assert.equal(b.nextPayday(c.today, c.payday), c.expected.nextPayday);
    assert.equal(b.previousPayday(c.today, c.payday), c.expected.cycleStart);
  });
}

for (const c of budget.today) {
  test("§2 " + c.name, () => {
    const i = c.input;
    const txs = i.transactions.map((t) => ({ type: t.type, amount: t.amount, occurredAt: at(t.at), fixed: !!t.fixed }));
    const r = b.computeToday(
      {
        balance: i.balance,
        balanceAt: at(i.balanceAt),
        payday: i.payday,
        cardUnpaid: i.cardUnpaid,
        fixedDays: i.fixed.map((f) => f.day),
        fixedAmounts: i.fixed.map((f) => f.amount),
        protectedTotal: i.protectedTotal,
        transactions: txs,
        hasTransactions: txs.length > 0,
        savedSinceBalance: i.savedSinceBalance,
        days: i.dayWeights ? { preset: "CUSTOM", weights: i.dayWeights } : b.DEFAULT_DAYS,
        plans: i.plans ?? [],
      },
      i.today,
    );
    for (const [key, value] of Object.entries(c.expected)) assert.deepEqual(plain(r[key]), value, key);
  });
}

for (const c of policy("character").cases) {
  test("§4 " + c.name, () => {
    const budgets = Object.entries(c.budgets).sort(([a], [b2]) => (a < b2 ? -1 : 1));
    const r = b.characterScore(budgets, new Map(Object.entries(c.spent)), new Set(c.attended), c.today);
    assert.equal(r.points, c.expected.points);
    assert.equal(r.delta, c.expected.delta);
    assert.equal(r.peak, c.expected.peak);
    assert.equal(b.characterLevel(r.points), c.expected.level);
    assert.equal(b.characterLevel(r.peak), c.expected.peakLevel);
  });
}

const { addDays } = loadTs("local/time.ts");
for (const c of policy("day-weights").record) {
  test("§5 " + c.name, () => {
    const spent = new Map();
    const add = (d, v) => spent.set(d, (spent.get(d) ?? 0) + v);
    for (const r of c.records) {
      if (r.date) {
        add(r.date, r.amount);
        continue;
      }
      for (let d = r.from; d <= r.to; d = addDays(d, 1)) {
        const v = r.byWeekday[b.dayIndex(d)];
        if (v > 0) add(d, v);
      }
    }
    const r = b.weightsFromRecords(spent, c.today);
    assert.equal(r.from, c.expected.from);
    assert.equal(r.to, c.expected.to);
    assert.equal(r.days, c.expected.days);
    assert.equal(r.weekdays, c.expected.weekdays);
    assert.deepEqual(plain(r.weights), c.expected.weights);
  });
}

test("decimal division rounds half-even at 34 digits like DECIMAL128", () => {
  const { Dec } = loadTs("local/decimal.ts");
  // 2/3 = 0.6666...67 (34 digits)
  const q = Dec.of(2).divide(Dec.of(3));
  assert.equal(q.m.toString(), "6".repeat(33) + "7");
  assert.equal(q.e, -34);
  // 1/8 is exact
  const e = Dec.of(1).divide(Dec.of(8));
  assert.equal(e.compare(Dec.of(125).divide(Dec.of(1000))), 0);
  assert.equal(Dec.of(7).divide(Dec.of(2)).floor().toBigInt(), 3n);
});
