const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTs } = require("./helpers/load-ts.cjs");
const { directAction, promptFor } = loadTs("service/mate/routing.ts");
const { resolve } = loadTs("service/mate/intent.ts");
const { runTurn, nextContext } = loadTs("service/mate/engine.ts", {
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
    for (const text of ["택시비 9000원 결제했나?", "마트 9000원 결제했었나", "빵 9000원 낸 거 맞아?"]) {
      assert.equal(directAction(text, ctx).kind, "ask");
      assert.equal(resolve({ intent, amount: 9000, target: "last" }, text, ctx).kind, "ask");
    }
  }
});

test("a completed payment survives broken extraction without trusting an invented date", () => {
  for (const model of [null, { intent: "RECORD", amount: 100, when: "내일", title: "가짜" }]) {
    const action = resolve(model, "어제 문구점 4,700원 결제했음", ctx);
    assert.equal(action.kind, "record");
    const [item] = action.items;
    assert.equal(item.title, "문구점");
    assert.equal(item.date, "2026-12-20");
    assert.equal(item.amount, 4700);
    assert.equal(item.type, "EXPENSE");
  }
  assert.equal(resolve(null, "내일 4700원 결제했음", ctx).kind, "ask");
});

test("five turns preserve the item, total and date until topic change without saving", async () => {
  const { data, categories, store } = await evaluationLedger("여유");
  const before = JSON.stringify(await store.snapshot());
  let context = {};
  for (const [text, kind, amount, date, title] of [
    ["오늘 치킨 2만원 먹어도 돼?", "simulate", 20000, ctx.today, "치킨"],
    ["맥주까지 하면 3만원인데?", "simulate", 30000, ctx.today, "치킨 · 맥주"],
    ["그럼 내일 먹는 건?", "simulate", 30000, "2026-12-22", "치킨 · 맥주"],
    ["그냥 예정 지출로 잡아줘", "plan", 30000, "2026-12-22", "치킨 · 맥주"],
    ["금액만 32,000원으로 바꿔줘", "plan", 32000, "2026-12-22", "치킨 · 맥주"],
    ["오늘 예산 얼마야?", "budget"],
  ]) {
    const turn = await runTurn({ text, ctx: { ...ctx, categories, ...context }, data, mate: "FRIEND",
      signal: new AbortController().signal, nano: { generate: async () => '{"intent":"EDIT","target":"last","amount":999}' } });
    assert.equal(turn.action.kind, kind, text);
    const actual = turn.action.draft ?? turn.action;
    assert.equal(actual.title, title);
    assert.equal(actual.date, date);
    assert.equal(actual.amount, amount);
    context = nextContext(turn);
  }
  assert.equal(context.lastSpend, undefined);
  assert.equal(context.pendingPlan, null);
  assert.equal(JSON.stringify(await store.snapshot()), before);
});

test("a dated quick reply carries its own item and total across a topic change", () => {
  const preview = resolve(null, "내일 피자 15000원 써도 돼?", ctx);
  assert.equal(preview.title, "피자");
  const plan = resolve({ intent: "RECORD", title: "다른 것" },
    "2026년 12월 22일 피자 · 음료 18000원 예정 지출로 등록해 줘",
    { ...ctx, lastSpend: { amount: 7000, date: "2026-12-24", title: "점심" } });
  assert.equal(plan.kind, "plan");
  assert.equal(plan.draft.title, "피자 · 음료");
  assert.equal(plan.draft.date, "2026-12-22");
  assert.equal(plan.draft.amount, 18000);
});

test("clear income is recovered without guessing from an ambiguous amount", () => {
  const categories = [...ctx.categories, { id: 2, type: "INCOME", name: "기타 수입" }];
  for (const raw of [null, { intent: "RECORD", type: "EXPENSE", when: "어제" }]) {
    const a = resolve(raw, "부수입 2만원 들어왔어", { ...ctx, categories });
    assert.equal(a.kind, "record");
    assert.equal(a.items[0].type, "INCOME");
    assert.equal(a.items[0].amount, 20000);
    assert.equal(a.items[0].date, ctx.today);
  }
  for (const text of ["부수입 2만원 들어왔어?", "내일 부수입 2만원 들어왔어", "부수입 2만원 3만원 받았어"]) {
    assert.equal(resolve(null, text, { ...ctx, categories }).kind, "ask");
  }
  assert.equal(directAction("나 오늘 남은 돈 알려줄래?", ctx).scope, "today");
});

test("questions with trailing reactions stay safe while polite edits remain actionable", () => {
  for (const tail of ["?ㅋㅋ", "?😂", "? 맞지?"]) {
    const a = resolve({ intent: "RECORD" }, "택시비 9000원 결제했나" + tail, ctx);
    assert.equal(a.kind, "ask");
  }
  assert.equal(resolve({ intent: "RECORD" }, "택시비 9000원 결제했어ㅋㅋ", ctx).kind, "record");
  assert.equal(resolve({ intent: "BUDGET" }, "내일 1만원 쓰면 예산 잡아줄래?", ctx).kind, "simulate");
  const plan = resolve({ intent: "PLAN", title: "영화" }, "내일 영화 약속 잡아줄래?", ctx);
  assert.equal(plan.kind, "plan");
  const move = resolve({ intent: "PLAN_EDIT" }, "그 약속을 모레로 옮겨 줄래?", { ...ctx, pendingPlan: plan.draft });
  assert.equal(move.draft.date, "2026-12-23");
  const edit = resolve({ intent: "EDIT", target: "last", amount: 9600 }, "마지막 기록을 9600원으로 변경해 줄래?", ctx);
  assert.equal(edit.change.amount, 9600);
});

test("combined requests keep all instructions and never silently drop a lookup", () => {
  for (const text of ["오늘 예산이랑 총지출 알려줘", "지난달 총지출이랑 오늘 예산 알려줘", "어제 빵집 3200원 적어줘. 총지출은?"]) {
    assert.equal(directAction(text, ctx)?.kind ?? "ask", "ask");
    assert.equal(resolve({ intent: "RECORD" }, text, ctx).kind, "ask");
    const system = promptFor(text, ctx);
    assert.match(system, /- RECORD:/);
    assert.match(system, /- SPENDING:/);
    assert.doesNotMatch(system, /예시 출력/);
  }
  assert.equal(resolve({ intent: "BUDGET" }, "오늘 예산이랑 총지출 알려줘", ctx).kind, "ask");
  assert.equal(directAction("오늘 예산 알려줘", ctx).kind, "budget");
  assert.equal(directAction("총지출 얼마야", ctx).kind, "spending");
});

test("ranking categories and checking whether a purchase was recorded are different requests", () => {
  assert.equal(directAction("이번 주 소비가 큰 항목 보여줘", ctx).focus, "category");
  for (const text of ["간식 6700원 등록됐는지 봐줘", "점심 8000원 기록했는지 알려줘"]) {
    assert.equal(directAction(text, ctx).kind, "ask");
    assert.equal(resolve({ intent: "RECORD" }, text, ctx).kind, "ask");
  }
});

test("all three cats keep ledger answers and cards in sync while speaking in distinct voices", async () => {
  const { data, categories, store } = await evaluationLedger("여유");
  const before = JSON.stringify(await store.snapshot());
  const cases = [
    ["오늘 예산 얼마야?", "BUDGET"], ["오늘 치킨 2만원 먹어도 돼?", "SIMULATE"],
    ["이번 달 진짜 망했어ㅠㅠ", "OTHER"], ["오늘 예산이랑 총지출 알려줘", "BUDGET"],
    ["지금 내 주머니 사정 어때?", "BUDGET"], ["최근 소비 습관이 궁금해", "SPENDING"],
    ["이번 주에 돈을 얼마나 쓴 건지 알고 싶어", "SPENDING"], ["내일 예산 얼마야?", "BUDGET"],
    ["안녕!", "OTHER"], ["고마워", "OTHER"],
  ];
  for (const [text, intent] of cases) {
    const results = [];
    for (const mate of ["ANALYST", "FRIEND", "COACH"]) {
      let calls = 0;
      const nano = { generate: async ({ temperature }) => {
        calls++;
        return temperature ? "999원 남았어요." : JSON.stringify({ intent, focus: text.includes("습관") ? "habit" : "total" });
      } };
      const turn = await runTurn({ text, mate, ctx: { ...ctx, categories }, data, nano, signal: new AbortController().signal });
      if (directAction(text, ctx)) assert.equal(calls, 0);
      assert.doesNotMatch(turn.reply, /999원 남았어요/);
      results.push(turn);
    }
    assert.equal(new Set(results.map(t => t.reply)).size, 3, text);
    assert.equal(new Set(results.map(t => JSON.stringify([t.action, t.answer.card, t.answer.facts, t.answer.direction]))).size, 1, text);
    assert.equal(new Set(results.map(t => JSON.stringify(t.reply.match(/[0-9,]+원/g)))).size, 1, text);
  }
  assert.equal(JSON.stringify(await store.snapshot()), before);
});

test("casual comments cannot change register, claim completion or rewrite the amount", () => {
  const { acceptComment } = loadTs("service/mate/narrate.ts");
  for (const id of ["FRIEND", "COACH"]) {
    assert.equal(acceptComment("같이 살펴보자.", "room", id), "같이 살펴보자.");
    for (const comment of ["여유가 있어요.", "기록했어.", "500원 더 써도 돼.", "생활비가 부족해.", "굶어."]) {
      assert.equal(acceptComment(comment, "room", id), null);
    }
  }
});
