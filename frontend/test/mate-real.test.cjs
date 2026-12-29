const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTs } = require("./helpers/load-ts.cjs");
const { questions, freshQuestions, matches, expectedIntent } = loadTs("service/mate/realQuestions.ts");
const { resolve } = loadTs("service/mate/intent.ts");
const ctx = {
  today: "2026-12-21",
  categories: [
    { id: 1, name: "기타", type: "EXPENSE" },
    { id: 2, name: "기타 수입", type: "INCOME" },
  ],
};

test("separate development and held-out sentence families", () => {
  assert.equal(new Set(questions.map((q) => q.text)).size, 2000);
  assert.equal(questions.filter((q) => q.final).length, 400);
  for (const group of new Set(questions.map((q) => q.group))) {
    const all = questions.filter((q) => q.group === group);
    assert.equal(all.filter((q) => q.final).length, all.length / 5);
  }
});

test("new device evaluation is separate and has no repeated prompts", () => {
  assert.equal(freshQuestions.length, 100);
  assert.equal(new Set([...questions, ...freshQuestions].map((q) => q.text)).size, 2100);
});

test("169 device misses: fallback with missing intent or a generic spending result", () => {
  // The device did not retain raw model JSON. These are stress inputs, not real model responses.
  const { recheckIndices } = loadTs("service/mate/recheck.ts");
  const ordered = [...questions.filter((q) => !q.final), ...questions.filter((q) => q.final)];
  assert.equal(recheckIndices.length, 169);
  assert.equal(new Set(recheckIndices).size, 169);
  for (const index of recheckIndices) {
    const q = ordered[index];
    for (const model of [null, { intent: "OTHER" }, { intent: "SPENDING", focus: "total" }, { intent: "RECORD" }]) {
      assert.ok(matches(q, resolve(model, q.text, ctx)), q.text);
    }
  }
});

// Supply a coarse intent, never the expected date or actual amount. Stress unsafe requests with RECORD.
function replay(q) {
  const intent = ["safe", "clarify"].includes(q.expected) ? "RECORD" : expectedIntent(q);
  const model = {
    intent,
    focus: q.expected,
    kind: q.expected === "save" ? "save" : "spend",
    type: q.expected === "income" ? "INCOME" : "EXPENSE",
    amount: 999999,
    target: "last",
  };
  const prior = q.previous && resolve({ intent: "BUDGET" }, q.previous, ctx);
  return resolve(model, q.text, { ...ctx, focusDate: prior?.date });
}
test("direct answers match the replay oracle without any model fields", () => {
  const { directAction } = loadTs("service/mate/routing.ts");
  let direct = 0;
  for (const q of [...questions, ...freshQuestions]) {
    const prior = q.previous && resolve({ intent: "BUDGET" }, q.previous, ctx);
    const action = directAction(q.text, { ...ctx, focusDate: prior?.date });
    if (!action) continue;
    direct++;
    assert.ok(matches(q, action), JSON.stringify({ group: q.group, action }));
  }
  assert.ok(direct > 0);
  console.log("Direct answers", direct, "/", questions.length + freshQuestions.length);
});

test("ten real in-memory ledger profiles, no writes from previews", async () => {
  const { profiles, evaluationLedger } = loadTs("service/mate/evaluationLedger.ts");
  const { answer } = loadTs("service/mate/answer.ts", {
    "expo-modules-core": { requireOptionalNativeModule: () => null },
  });
  const available = [null, 142857, 0, 70000, 5000, 8000, 0, 8400, -5000, 10000];
  for (const [i, profile] of profiles.entries()) {
    const { store, data } = await evaluationLedger(profile);
    const before = JSON.stringify(await store.snapshot());
    const current = await answer({ kind: "budget", scope: "today" }, data, ctx.today);
    if (available[i] === null) assert.equal(current.card.kind, "setup");
    else {
      assert.ok(current.text.includes(Math.abs(available[i]).toLocaleString("ko-KR") + "원"), profile);
      if (available[i] === 0) assert.equal(current.facts, undefined);
      else assert.equal(current.direction, available[i] > 0 ? "room" : "over");
    }
    const christmas = await answer({ kind: "datedBudget", date: "2026-12-25" }, data, ctx.today);
    if (profile === "예정 지출") assert.match(christmas.text, /40,000원.*35,000원.*5,000원/);
    if (profile === "내일 수입") assert.match(christmas.text, /다음 수입일/);
    for (const question of questions.filter((q) => !q.final).filter((_, index) => index % 10 === i)) {
      const result = await answer(replay(question), data, ctx.today);
      assert.ok(result.text.length, question.group);
      if (["safe", "clarify", "support"].includes(question.expected)) assert.equal(result.card, undefined);
    }
    assert.equal(JSON.stringify(await store.snapshot()), before, profile);
  }
});

test("a RECORD misclassification cannot propose a write for a read-only question", () => {
  const readOnly = questions.filter((q) => !["record", "income", "plan", "followPlan", "edit"].includes(q.expected));
  const failures = readOnly.filter((q) =>
    ["plan", "record", "edit"].includes(resolve({ intent: "RECORD" }, q.text, ctx).kind),
  );
  assert.equal(failures.length, 0, JSON.stringify(failures.slice(0, 2)));
  for (const text of ["만원 썼어", "오늘 2만 원 결제했어", "방금 8천원 냈어"]) {
    assert.equal(resolve({ intent: "RECORD" }, text, ctx).kind, "record");
  }
});

for (const final of [false, true]) {
  if (final && process.env.MATE_DEV_ONLY) continue;
  test(final ? "held-out replay" : "development replay", () => {
    const set = questions.filter((q) => q.final === final);
    const failures = set.filter((q) => !matches(q, replay(q)));
    const groups = {};
    for (const q of failures) {
      const g = (groups[q.group] ??= { count: 0, sample: q.text, actual: replay(q) });
      g.count++;
    }
    console.log(set.length - failures.length, "/", set.length, JSON.stringify(groups));
    assert.equal(failures.length, 0);
  });
}
