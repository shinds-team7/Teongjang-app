const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTs } = require("./helpers/load-ts.cjs");
const { openLedger } = require("./helpers/ledger.cjs");
const { Store, MemoryPersistence } = loadTs("local/store.ts");
const { budgetRate, changeFactors, compareSpending, keyNumbers, percent, periodDays, settled, shortWon, weekdaySpending } =
  loadTs("service/reportView.ts");
const plain = (value) => JSON.parse(JSON.stringify(value));
const totals = (...rows) => ({
  expenseTotal: rows.reduce((sum, r) => sum + r[2], 0),
  byCategory: rows.map(([categoryId, name, amount]) => ({ categoryId, name, amount })),
});
const texts = (current, previous) => plain(changeFactors(current, previous).map((f) => f.text));

test("headline compares totals and only gives a rate when the earlier period has spending", () => {
  const base = "지난달 같은 기간";
  assert.deepEqual(plain(compareSpending(120000, 200000, base)),
    { delta: -80000, headline: "지난달 같은 기간보다\n8만원 덜 썼어요", rate: "40% 감소" });
  assert.equal(compareSpending(200500, 100000, base).headline, "지난달 같은 기간보다\n100,500원 더 썼어요");
  assert.equal(compareSpending(200500, 100000, base).rate, "100% 증가");
  assert.equal(compareSpending(12000, 0, "직전 4일").headline, "직전 4일보다\n12,000원 더 썼어요");
  assert.equal(compareSpending(12000, 0, base).rate, undefined);
  assert.equal(compareSpending(0, 0, base).headline, "두 기간 모두 기록한 지출이 없어요");
  assert.equal(compareSpending(5000, 5000, base).headline, "지난달 같은 기간과 똑같이 썼어요");
  assert.equal(compareSpending(5000, 5000, base).rate, undefined);
});

test("short amounts and rates never change the recorded amount", () => {
  assert.deepEqual([0, 9000, 80000, 83500, 12340000, 100000000].map(shortWon),
    ["0원", "9,000원", "8만원", "83,500원", "1,234만원", "100,000,000원"]);
  assert.equal(percent(1, 1000), "1% 미만");
  assert.equal(percent(29000, 100000), "29%");
  assert.equal(percent(999, 1000), "99%");
  assert.equal(percent(0, 10), "0%");
});

test("averages count both ends of the period and skip the per-expense average without expenses", () => {
  assert.equal(periodDays("2026-12-15", "2026-12-15"), 1);
  assert.equal(periodDays("2024-02-28", "2024-03-01"), 3);
  const s = { from: "2026-12-01", to: "2026-12-15", incomeTotal: 50000, expenseTotal: 100000, expenseCount: 3 };
  assert.deepEqual(plain(keyNumbers(s)), { days: 15, balance: -50000, perDay: 6666, perExpense: 33333 });
  assert.equal(keyNumbers({ ...s, expenseTotal: 0, expenseCount: 0 }).perExpense, undefined);
});

test("the largest factor follows the direction of the total, by category id", () => {
  // The largest single change is an increase, but the total went down.
  assert.deepEqual(texts(totals([1, "식비", 100000], [2, "카페", 0], [3, "교통", 10000]),
    totals([2, "카페", 60000], [3, "교통", 60000], [1, "식비", 0])), ["카페 지출이 60,000원 줄었어요"]);
  // Same name, different id: still two categories. One side only counts as 0 on the other.
  assert.deepEqual(texts(totals([7, "기타", 9000]), totals([8, "기타", 4000])), ["기타 지출이 9,000원 늘었어요"]);
  assert.deepEqual(texts(totals(), totals([1, "식비", 13000])), ["식비 지출이 13,000원 줄었어요"]);
});

test("ties share one line, equal totals show both directions, and no change shows nothing", () => {
  assert.deepEqual(texts(totals([1, "식비", 5000], [2, "카페", 5000]), totals()), ["식비·카페 지출이 각각 5,000원 늘었어요"]);
  assert.deepEqual(texts(totals([1, "식비", 5], [2, "카페", 5], [3, "교통", 5]), totals()), ["식비 외 2개 분류 지출이 각각 5원 늘었어요"]);
  assert.deepEqual(texts(totals([1, "식비", 5000]), totals([2, "카페", 5000])),
    ["식비 지출이 5,000원 늘었어요", "카페 지출이 5,000원 줄었어요"]);
  assert.deepEqual(texts(totals([1, "식비", 5000]), totals([1, "식비", 5000])), []);
  assert.deepEqual(texts(totals(), totals()), []);
});

test("weekday totals come from the ledger days of the same period", async () => {
  const { run } = openLedger(new Store(new MemoryPersistence()), () => Date.parse("2026-12-15T12:00:00+09:00"));
  await run((l) => l.me());
  // 11-30 is a Monday outside the period. 12-06 23:30 in Seoul is a Sunday.
  for (const [at, type, amount] of [["2026-11-30T12:00", "EXPENSE", 90000], ["2026-12-01T12:00", "EXPENSE", 3000],
    ["2026-12-06T23:30", "EXPENSE", 7000], ["2026-12-08T00:10", "EXPENSE", 4000], ["2026-12-07T12:00", "INCOME", 500000]]) {
    const categoryId = (await run((l) => l.listCategories(type)))[0].id;
    await run((l) => l.createTransaction({ type, title: "기록", amount, categoryId, occurredAt: at + ":00+09:00" }));
  }
  const { daily } = await run((l) => l.summary({ from: "2026-12-01", to: "2026-12-15" }));
  const { max, week } = weekdaySpending(daily);
  assert.equal(max, 7000);
  assert.deepEqual(plain(week.map((d) => [d.label, d.amount, d.days, d.top])), [["월", 0, 2, false], ["화", 7000, 3, true],
    ["수", 0, 2, false], ["목", 0, 2, false], ["금", 0, 2, false], ["토", 0, 2, false], ["일", 7000, 2, true]]);
  const short = weekdaySpending([{ date: "2026-12-14", expense: 0, income: 0 }]);
  assert.deepEqual(plain(short.week.map((d) => d.days)), [1, 0, 0, 0, 0, 0, 0]);
  assert.ok(short.week.every((d) => !d.top));
});

test("budget rate divides only by judged days", () => {
  assert.deepEqual(plain(budgetRate({ kept: 2, over: 1 })), { judged: 3, rate: "66%" });
  assert.equal(budgetRate({ kept: 0, over: 0 }), undefined);
});

test("a result is used only when it finished without error for exactly the requested period", () => {
  const data = { from: "2026-12-01", to: "2026-12-15" };
  assert.equal(settled({ data, loading: false }, data.from, data.to), data);
  assert.equal(settled({ data, loading: true }, data.from, data.to), undefined);
  assert.equal(settled({ data, loading: false, error: Error("x") }, data.from, data.to), undefined);
  assert.equal(settled({ data, loading: false }, "2026-12-11", data.to), undefined);
  assert.equal(settled({ loading: false }, undefined, undefined), undefined);
});
