const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTs } = require("./helpers/load-ts.cjs");
const { directAction, promptFor } = loadTs("service/mate/routing.ts");
const { resolve } = loadTs("service/mate/intent.ts");
const { runTurn } = loadTs("service/mate/engine.ts", {
  "expo-modules-core": { requireOptionalNativeModule: () => null },
});
const { evaluationLedger } = loadTs("service/mate/evaluationLedger.ts");
const ctx = { today: "2026-12-21", categories: [{ id: 1, type: "EXPENSE", name: "기타" }] };

test("direct lookups and previews skip both generations", async () => {
  const { data, categories, store } = await evaluationLedger("여유");
  const before = JSON.stringify(await store.snapshot());
  for (const [text, kind] of [
    ["오늘 얼마까지 써도 돼?", "budget"], ["이번주 예산은?", "budget"],
    ["이번달 얼마 썼어?", "spending"], ["오늘 1만원 쓰면?", "simulate"],
  ]) {
    let calls = 0;
    const turn = await runTurn({ text, ctx: { ...ctx, categories }, data, mate: "FRIEND",
      signal: new AbortController().signal, nano: { generate: async () => { calls++; return "{}"; } } });
    assert.equal(turn.action.kind, kind);
    assert.equal(calls, 0);
    assert.equal(turn.reply, turn.answer.text);
  }
  assert.equal(JSON.stringify(await store.snapshot()), before);
});

test("similarity only narrows unambiguous prompts and never produces a write", () => {
  const text = "마지막 기록을 9600원으로 고쳐줘";
  assert.equal(directAction(text, ctx), undefined);
  const edit = promptFor(text, ctx);
  assert.match(edit, /예시 출력: .*EDIT/);
  assert.doesNotMatch(edit, /- SPENDING:/);
  const lookup = promptFor("이번 달에 돈 안 쓴 날이 며칠이야?", ctx);
  assert.match(lookup, /예시 출력: .*norecord/);
  assert.doesNotMatch(lookup, /- RECORD:/);
  for (const full of [promptFor("잘 모르겠어", ctx), promptFor(text, { ...ctx, focusDate: ctx.today })]) {
    assert.match(full, /- RECORD:/);
    assert.match(full, /- SPENDING:/);
    assert.doesNotMatch(full, /예시 출력/);
  }
});

test("uncertain purchase questions cannot become a proposal", () => {
  for (const intent of ["RECORD", "EDIT", "PLAN", "PLAN_EDIT"]) {
    const text = "택시비 9000원 결제했나?";
    assert.equal(directAction(text, ctx), undefined);
    assert.equal(resolve({ intent, amount: 9000, target: "last" }, text, ctx).kind, "ask");
  }
});
