const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTs } = require("./helpers/load-ts.cjs");
const { runTurn, nextContext } = loadTs("service/mate/engine.ts", {
  "expo-modules-core": { requireOptionalNativeModule: () => null },
});
const { evaluationLedger } = loadTs("service/mate/evaluationLedger.ts");
const { evaluationToday: today } = loadTs("service/mate/evaluationCases.ts");
const { conversations, matchesStep } = loadTs("service/mate/conversationCases.ts");

test("device batch 23 reports synthetic dialogue counters only", async (t) => {
  const { benchmark } = loadTs("service/mate/benchmark.ts", {
    "expo-modules-core": { requireOptionalNativeModule: () => null },
  });
  const rows = [];
  t.mock.method(console, "info", (tag, payload) => {
    assert.equal(tag, "MateEval");
    rows.push(JSON.parse(payload));
  });
  const raw = '{"intent":"OTHER"}';
  const result = await benchmark({ generate: async ({ temperature }) => temperature ? "" : raw },
    new AbortController().signal, () => {}, 23);
  assert.equal(result, "기대 결과 일치 18 / 18");
  assert.equal(rows.length, conversations.length);
  for (const [index, row] of rows.entries()) {
    assert.equal(row.index, index);
    assert.ok(row.ok && row.unchanged);
    assert.ok(Object.values(row).every((v) => typeof v === "number" || typeof v === "boolean"));
  }
});

test("spending exactly the available budget is neither a shortage nor spare cash", async () => {
  const { data, categories } = await evaluationLedger("여유");
  const { todayAvailable } = await data.today();
  for (const delta of [-1, 0, 1]) {
    let calls = 0;
    const turn = await runTurn({
      text: `오늘 ${todayAvailable + delta}원 써도 돼?`, mate: "FRIEND", ctx: { today, categories },
      data, nano: { generate: async () => ++calls === 1 ? "{}" : "내일은 예산이 없어요." }, signal: new AbortController().signal,
    });
    assert.equal(calls, 1);
    assert.equal(turn.reply, turn.answer.text);
    assert.equal(turn.answer.direction, delta === 0 ? undefined : delta < 0 ? "room" : "over");
    assert.match(turn.reply, delta === 0 ? /0원/ : delta < 0 ? /1원이 남아요/ : /1원 더/);
  }
});

test("casual speech, emotional questions and ledger boundaries", async (t) => {
  for (const [profile, steps] of conversations) {
    await t.test(profile + " " + steps[0][0], async () => {
      const { data, categories, store } = await evaluationLedger(profile);
      const before = JSON.stringify(await store.snapshot());
      for (const raw of ["{}", '{"intent":"RECORD","amount":999999}', "invalid"]) {
        let context = {};
        for (const step of steps) {
          const nano = { generate: async ({ temperature }) => temperature ? "정신 차리세요." : raw };
          const turn = await runTurn({ text: step[0], mate: "FRIEND", ctx: { today, categories, ...context }, data, nano, signal: new AbortController().signal });
          assert.ok(matchesStep(step, turn), step[0] + " → " + turn.reply);
          assert.doesNotMatch(turn.reply, /정신 차리세요/);
          context = nextContext(turn);
        }
      }
      assert.equal(JSON.stringify(await store.snapshot()), before);
    });
  }
});

// Mock classification only. Dates, amounts, cards and follow-up context come from the app.
function dialogues(day, date, amount) {
  const won = amount.toLocaleString("ko-KR") + "원";
  const budget = (text, target) => [text, "BUDGET", "datedBudget", target];
  const start = budget(day + "에 얼마까지 쓸 수 있어?", date);
  const spend = (text, target, value = amount) => [text, "SIMULATE", "simulate", target, value];
  const check = spend("그날 " + won + " 써도 돼?", date);
  const change = spend("그러면 4만원은?", date, 40000);
  const reset = ["오늘 예산 얼마야?", "BUDGET", "budget"];
  const plan = [day + "에 식사 " + won + " 예정 지출로 등록해 줘", "PLAN", "plan", date, amount];
  const edit = ["금액만 4만원으로 수정해 줘", "PLAN_EDIT", "plan", date, 40000];
  const move = ["날짜를 12월 28일로 바꿔 줘", "PLAN_EDIT", "plan", "2026-12-28", amount];
  return [
    [start, check, change],
    [start, check, budget("그럼 12월 28일 예산은?", "2026-12-28"), spend("그날 " + won + "은?", "2026-12-28")],
    [start, spend("그럼 " + won + "은?", date), reset, ["그럼 모레는?", "RECORD", "datedBudget", "2026-12-23"], ["크리스마스는?", "OTHER", "datedBudget", "2026-12-25"]],
    [start, check, reset, spend("그럼 4만원 써도 돼?", undefined, 40000)],
    [start, check, ["그날 " + won + " 등록해 줘", "PLAN", "plan", date, amount]],
    [plan, edit, [...move.slice(0, 4), 40000]],
    [plan, move, [...edit.slice(0, 3), "2026-12-28", 40000]],
    [plan, reset, [edit[0], "PLAN_EDIT", "ask"]],
    [plan, check, [edit[0], "PLAN_EDIT", "ask"]],
    [start, check, spend("그럼 12월 28일에 4만원 쓰면?", "2026-12-28", 40000), reset, start],
  ];
}

test("300 multi-turn conversations with isolated context and no automatic writes", async (t) => {
  const { data, categories, store } = await evaluationLedger("여유");
  const before = JSON.stringify(await store.snapshot());
  const signal = new AbortController().signal;
  let count = 0;
  for (const [day, date] of [["내일", "2026-12-22"], ["모레", "2026-12-23"], ["크리스마스", "2026-12-25"]]) {
    for (const amount of [500, 1200, 3500, 5000, 8000, 12000, 15500, 25000, 60000, 150000]) {
      for (const steps of dialogues(day, date, amount)) {
        await t.test(++count + " " + steps.map(([text]) => text).join(" → "), async () => {
          let context = {};
          for (const [text, intent, kind, target, value] of steps) {
            const nano = { generate: async ({ temperature }) => temperature ? "" : JSON.stringify({ intent }) };
            const turn = await runTurn({ text, mate: "ANALYST", ctx: { today, categories, ...context }, data, nano, signal });
            const a = turn.action;
            const actual = a.kind === "plan" ? a.draft : a;
            assert.deepEqual([a.kind, actual.date ?? undefined, actual.amount], [kind, target, value], text);
            assert.ok(turn.reply.trim());
            if (kind === "plan") assert.equal(turn.answer.card?.kind, "plan");
            else assert.ok(!["plan", "record", "edit"].includes(turn.answer.card?.kind));
            context = nextContext(turn);
          }
        });
      }
    }
  }
  assert.equal(count, 300);
  assert.equal(JSON.stringify(await store.snapshot()), before);
});

test("spending corrections use the last preview, even with a wrong model classification", async (t) => {
  const { data, categories, store } = await evaluationLedger("여유");
  const before = JSON.stringify(await store.snapshot());
  const tomorrow = "2026-12-22";
  const first = ["오늘 치킨 2만원 먹어도 돼?", "simulate", 20000, today];
  const move = ["그냥 내일 먹을까?", "simulate", 20000, tomorrow];
  const flows = [
    [first, ["아 아니다 3만원", "simulate", 30000, today], ["맥주까지 하면 4만원인데", "simulate", 40000, today],
      ["그냥 내일 먹을까?", "simulate", 40000, tomorrow], ["그럼 그렇게 등록해줘", "plan", 40000, tomorrow]],
    [first, move, ["아니 2만원 말고 3만원", "simulate", 30000, tomorrow]],
    [first, move, ["금액만 12,500원으로 바꿔줘", "simulate", 12500, tomorrow]],
    [first, move, ["모레는?", "simulate", 20000, "2026-12-23"]],
    [first, move, ["그럼 맥주까지 해서 4만원은?", "simulate", 40000, tomorrow]],
    [first, move, ["그럼 3만원 더?", "ask"]],
    [first, ["그럼 그렇게 등록해줘", "ask"]],
    [first, move, ["등록하지 마", "ask"]],
    [first, move, ["오늘 예산 얼마야?", "budget"], ["그럼 모레는?", "datedBudget", undefined, "2026-12-23"]],
  ];
  for (const intent of ["OTHER", "RECORD", "SIMULATE"]) {
    for (const steps of flows) {
      await t.test(intent + " " + steps.map(([text]) => text).join(" → "), async () => {
        let context = {};
        for (const [text, kind, amount, date] of steps) {
          const nano = { generate: async ({ temperature }) => temperature ? "" : JSON.stringify({ intent, amount: 999999 }) };
          const turn = await runTurn({ text, mate: "ANALYST", ctx: { today, categories, ...context }, data, nano, signal: new AbortController().signal });
          const a = turn.action;
          const value = a.kind === "plan" ? a.draft : a;
          assert.deepEqual([a.kind, value.amount, value.date], [kind, amount, date], text);
          if (kind === "simulate") {
            assert.equal(a.mode, "spend");
            assert.equal(turn.answer.card?.kind, "change");
          } else if (kind === "plan") assert.equal(turn.answer.card?.kind, "plan");
          else if (kind === "ask") assert.equal(turn.answer.card, undefined);
          context = nextContext(turn);
          if (kind !== "simulate") assert.equal(context.lastSpend, undefined);
        }
      });
    }
  }
  assert.equal(JSON.stringify(await store.snapshot()), before);
});
