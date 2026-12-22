const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTs } = require("./helpers/load-ts.cjs");
const { resolve } = loadTs("service/mate/intent.ts");
const { evaluationCases, evaluationToday } = loadTs("service/mate/evaluationCases.ts");
const ctx = { today: evaluationToday, categories: [{id: 1, type: "EXPENSE", name: "기타"}] };
test("follow-up, intent safety and long weekends", () => {
  const follow = { ...ctx, focusDate:"2026-12-25" };
  const run = text => resolve({intent:"PLAN"}, text, follow);
  assert.equal(run("그럼 10만원은?").amount, 100000);
  assert.equal(run("그냥 7만원으로 잡아줘").draft.date, follow.focusDate);
  assert.equal(run("내일 등록하지 마").kind, "ask");
  assert.equal(run("다음 연휴에 얼마 써도 돼?").date, "2026-12-25");
  assert.equal(run("설날에 얼마 써도 돼?").date, "2027-02-07");
  assert.equal(run("추석 연휴에 얼마 써도 돼?").date, "2027-09-14");
  assert.equal(run("크리스마스에 5만원이랑 7만원 쓰면?").kind, "ask");
});
test("anniversaries are opt-in and erasable", () => {
  const { personalDay } = loadTs("service/mate/anniversary.ts");
  assert.equal(personalDay("내 생일은 12월 25일이야", null), null);
  assert.equal(personalDay("내 생일은 2월 30일로 기억해 줘", null).value, undefined);
  const {value} = personalDay("내 생일은 12월 25일로 기억해 줘", null);
  assert.match(personalDay("내 생일에 얼마 써도 돼?", value).question, /^12월 25일/);
  assert.equal(personalDay("내 생일 잊어줘", value).value, "[]");
});
test("300 synthetic dated questions with PLAN classification", () => {
  const failures = evaluationCases.filter(c => {
    const a = resolve({intent:"PLAN"}, c.text, ctx);
    const value = a.draft ?? a;
    return a.kind !== c.kind || value.date !== c.date || (value.amount ?? null) !== c.amount;
  });
  console.log("matched", evaluationCases.length - failures.length, "/", evaluationCases.length);
  assert.equal(failures.length, 0, JSON.stringify(failures.slice(0, 3)));
});
