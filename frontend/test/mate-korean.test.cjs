// Amounts and dates the app reads itself from the user's sentence (the model's numbers must match these).
// Runs the Korean evaluation set; intent/category in the same file are measured on a device, not here.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTs } = require("./helpers/load-ts.cjs");
const evalSet = require("./fixtures/mate-eval-ko.json");

const k = loadTs("service/mate/korean.ts");

test("Korean evaluation set: every amount and date is read exactly", () => {
  const misses = [];
  for (const c of evalSet.cases) {
    const got = k.amounts(c.text).map((a) => a.amount);
    if (JSON.stringify(got) !== JSON.stringify(c.amounts)) misses.push(`${c.text}: amounts ${JSON.stringify(got)}`);
    const date = k.dateIn(c.text, evalSet.today, c.mode);
    if (date !== c.date) misses.push(`${c.text}: date ${date}`);
  }
  assert.deepEqual(misses, []);
});

test("bare numbers that are dates, counts or times are not money", () => {
  for (const t of ["5일에 만나", "3명이서 갔어", "2시에 보자", "10분 걸렸어", "2잔 마셨어", "만나서 반가워", "천천히 가자", "백화점 갔어"])
    assert.deepEqual([...k.amounts(t)], [], t);
});

test("Korean numerals and mixed units", () => {
  const one = (t) => k.amounts(t).map((a) => a.amount)[0];
  assert.equal(one("구천오백원"), 9500);
  assert.equal(one("십만원"), 100000);
  assert.equal(one("1억 2천만원"), 120000000);
  assert.equal(one("1,234,000원"), 1234000);
  assert.equal(one("2.5만원"), 25000);
  assert.equal(one("점심 12000"), 12000);
  assert.equal(one("오천 원"), 5000);
  assert.equal(one("만 원"), 10000);
  assert.equal(one("12000 원"), 12000);
  assert.equal(one("만 이천 원"), 12000);
});

test("amount-only corrections distinguish the particle 만 from the number", () => {
  const one = (text) => k.amounts(text)[0]?.amount;
  assert.equal(one("마지막 거래 금액만 오천원으로 변경 부탁해"), 5000);
  assert.equal(one("액수만 60,000원으로 해줘"), 60000);
  assert.equal(one("금액만 1만 2천원"), 12000);
  assert.equal(one("금액 만 오천원"), 15000);
  assert.equal(one("교통비 만 원"), 10000);
});

test("dates: past records never land in the future and plans never today", () => {
  const today = "2026-12-20"; // Sunday
  assert.equal(k.dateIn("금요일에 영화", today, "past"), "2026-12-18");
  assert.equal(k.dateIn("금요일에 영화", today, "future"), "2026-12-25");
  assert.equal(k.dateIn("25일에 저녁", today, "future"), "2026-12-25");
  assert.equal(k.dateIn("25일에 저녁", today, "past"), "2026-11-25");
  assert.equal(k.dateIn("2월 30일", today, "future"), null);
  assert.equal(k.dateIn("3일 전 택시", today, "past"), "2026-12-17");
  assert.equal(k.dateIn("점심", today, "past"), null);
});

test("spending periods and the matching previous period", () => {
  const p = k.periodIn("이번 달 얼마 썼어", "2026-12-20");
  assert.deepEqual({ ...p }, { from: "2026-12-01", to: "2026-12-20", label: "이번 달" });
  assert.deepEqual({ ...k.previousPeriod(p) }, { from: "2026-11-01", to: "2026-11-20" });
  // March 1~31 → February 1~28 (never past the month end)
  assert.deepEqual({ ...k.previousPeriod({ from: "2027-03-01", to: "2027-03-31" }) }, { from: "2027-02-01", to: "2027-02-28" });
  assert.equal(k.periodIn("지난달 지출", "2026-12-20").from, "2026-11-01");
  assert.equal(k.periodIn("이번 주 지출", "2026-12-20").from, "2026-12-14");
});
