// AI 메이트 answers from the on-device ledger, the narration guard and one whole turn with a MOCKED model.
// Numbers here come from the real ledger code; the model's sentences are fixed test strings.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTs } = require("./helpers/load-ts.cjs");

const stubs = { "expo-modules-core": { requireOptionalNativeModule: () => null } };
const { Store, MemoryPersistence } = loadTs("local/store.ts");
const { openLedger } = require("./helpers/ledger.cjs");
const q = loadTs("local/mate.ts");
const { answer } = loadTs("service/mate/answer.ts", stubs);
const n = loadTs("service/mate/narrate.ts", stubs);
const { runTurn } = loadTs("service/mate/engine.ts", stubs);
const plain = (v) => JSON.parse(JSON.stringify(v));

async function setup(today = "2026-12-20") {
  const clock = { now: Date.parse(today + "T12:00:00+09:00") };
  const store = new Store(new MemoryPersistence());
  const { run: execute, ledger } = openLedger(store, () => clock.now);
  const cats = await execute(ledger => ledger.listCategories("EXPENSE"));
  const id = (name) => cats.find((c) => c.name === name).id;
  const spend = (date, amount, title, cat = "식비") =>
    execute(ledger => ledger.createTransaction({ type: "EXPENSE", amount, title, categoryId: id(cat), occurredAt: `${date}T12:00:00+09:00` }));
  const data = {
    run: (fn) => store.run((s) => fn(s, ledger)),
    today: () => execute(ledger => ledger.todayBudget()).catch((e) => (e.code === "BUDGET_NOT_SET" ? null : Promise.reject(e))),
  };
  return { execute, store, data, id, spend, clock };
}

test("dated budgets respect planned money, payday and missing setup", async () => {
  const { execute, data, id } = await setup();
  const ask = date => answer({kind:"datedBudget", date}, data, "2026-12-20");
  assert.equal((await ask("2026-12-24")).card.kind, "setup");
  await execute(ledger => ledger.putSettings(settings));
  await execute(ledger => ledger.createPlan({ title:"약속", amount:50000, categoryId:id("식비"), date:"2026-12-24" }));
  const result = await ask("2026-12-24");
  assert.match(result.text, /168,750원/);
  assert.match(result.text, /118,750원/);
  assert.match((await ask("2026-12-28")).text, /^12월 28일은 다음 수입일이라 /);
  assert.match((await ask("2026-12-29")).text, /다음 수입일 이후라/);
});

const settings = { balance: 1000000, payday: 25, incomeAmount: 0, cardUnpaid: 0, seedBase: 0, fixedExpenses: [], protectedItems: [] };

test("§8 estimate: median of day totals in the last 90 days, rounded down to 100 won", async () => {
  const { store, spend, id } = await setup();
  for (const [d, a] of [["2026-12-01", 20000], ["2026-12-03", 27342], ["2026-12-05", 35000], ["2026-12-07", 48000], ["2026-12-09", 27000]]) await spend(d, a, "저녁");
  assert.deepEqual(plain(await store.run((s) => q.estimate(s, id("식비"), "2026-12-20"))), { amount: 27300, samples: 5, days: 90 });
  // Same day counts once (10,000 + 20,000 + 5,000 = 35,000 on one day); fewer than 3 days → no estimate.
  const two = await setup();
  await two.spend("2026-12-01", 10000, "아침", "카페");
  await two.spend("2026-12-01", 20000, "점심", "카페");
  await two.spend("2026-12-02", 5000, "저녁", "카페");
  assert.equal(await two.store.run((s) => q.estimate(s, two.id("카페"), "2026-12-20")), null);
});

test("spending: top categories with ratios and the same days of last month", async () => {
  const { data, spend } = await setup();
  await spend("2026-12-02", 30000, "점심");
  await spend("2026-12-03", 10000, "스타벅스", "카페");
  await spend("2026-11-05", 20000, "점심");
  const a = plain(await answer({ kind: "spending", focus: "category", from: "2026-12-01", to: "2026-12-20", label: "이번 달" }, data, "2026-12-20"));
  assert.equal(a.text, "이번 달은 식비 지출이 가장 많아요.");
  assert.deepEqual(a.card.rows.map((r) => [r.label, r.value, r.sub]), [["식비", "30,000원", "75%"], ["카페", "10,000원", "25%"], ["직전 같은 기간", "20,000원", "20,000원 더 썼어요"]]);
  assert.ok(a.facts.includes("직전 같은 기간(11월 1일~11월 20일) 20,000원, 20,000원 더 썼어요"));
});

test("no-record days are never called no-spend days", async () => {
  const { data, spend } = await setup();
  await spend("2026-12-02", 30000, "점심");
  const a = plain(await answer({ kind: "spending", focus: "norecord", from: "2026-12-01", to: "2026-12-20", label: "이번 달" }, data, "2026-12-20"));
  assert.equal(a.text, "이번 달에는 지출 기록이 없는 날이 19일이에요.");
  assert.doesNotMatch(a.text + a.facts.join(" "), /무지출/);
});

test("compare needs both periods and describes equal totals without claiming an increase", async () => {
  const { data, spend } = await setup();
  const ask = () => answer({kind:"spending",focus:"compare",from:"2026-12-20",to:"2026-12-20",label:"오늘"}, data, "2026-12-20");
  await spend("2026-12-19", 5000, "점심");
  assert.match((await ask()).text, /기록이 없어/);
  await spend("2026-12-20", 5000, "식사");
  assert.match((await ask()).text, /같은 금액/);
  await spend("2026-12-20", 1100, "우유");
  assert.match((await ask()).text, /1,100원 더/);
});

test("merchants, busiest days and a habit answer that needs enough records", async () => {
  const { data, spend } = await setup();
  await spend("2026-12-02", 4500, "스타벅스", "카페");
  await spend("2026-12-05", 4500, "스타벅스 ", "카페");
  await spend("2026-12-05", 30000, "점심");
  const m = plain(await answer({ kind: "spending", focus: "merchant", from: "2026-12-01", to: "2026-12-20", label: "이번 달" }, data, "2026-12-20"));
  assert.equal(m.text, "이번 달 가장 자주 결제한 곳은 스타벅스예요.");
  const byAmount = await answer({ kind:"spending", focus:"merchant", order:"amount", from:"2026-12-01", to:"2026-12-20", label:"이번 달" }, data,"2026-12-20");
  assert.equal(byAmount.card.rows[0].label, "점심");
  assert.match(byAmount.text, /30,000원/);
  const d = plain(await answer({ kind: "spending", focus: "day", from: "2026-12-01", to: "2026-12-20", label: "이번 달" }, data, "2026-12-20"));
  assert.equal(d.card.rows[0].label, "12월 5일(토)");
  const h = plain(await answer({ kind: "spending", focus: "habit", from: "2026-12-01", to: "2026-12-20", label: "이번 달" }, data, "2026-12-20"));
  assert.match(h.text, /기록이 적어서/);
});

test("budget questions need a budget; without one the mate offers setup instead of numbers", async () => {
  const { data } = await setup();
  const a = plain(await answer({ kind: "budget", scope: "today" }, data, "2026-12-20"));
  assert.equal(a.card.kind, "setup");
  assert.equal(a.facts, undefined);
});

test("simulation uses the ledger's calculator and changes nothing in the ledger", async () => {
  const { execute, data, store, spend, clock } = await setup();
  // The balance is entered at 09:00; records after that instant are taken off it (policies §2).
  clock.now = Date.parse("2026-12-20T09:00:00+09:00");
  await execute(ledger => ledger.putSettings(settings));
  clock.now = Date.parse("2026-12-20T12:00:00+09:00");
  await spend("2026-12-20", 10000, "점심");
  const before = await execute(ledger => ledger.todayBudget());
  const snapshot = JSON.stringify(await store.snapshot());
  const a = plain(await answer({ kind: "simulate", mode: "spend", amount: 100000, date: "2026-12-20" }, data, "2026-12-20"));
  const b = plain(await answer({ kind: "simulate", mode: "save", amount: 300000, date: null }, data, "2026-12-20"));
  const c = plain(await answer({ kind: "simulate", mode: "spend", amount: 200000, date: "2026-12-24" }, data, "2026-12-20"));
  assert.equal(JSON.stringify(await store.snapshot()), snapshot, "ledger rows unchanged");
  const after = await execute(ledger => ledger.todayBudget());
  assert.equal(after.todayAvailable, before.todayAvailable);
  // spend now: today's room drops by exactly the amount
  assert.deepEqual(a.card.rows[0], { label: "오늘 쓸 수 있는 돈", before: before.todayAvailable, after: before.todayAvailable - 100000 });
  // and the days after share less (same rule as a planned expense today, policies §2)
  assert.ok(a.card.rows[1].after < a.card.rows[1].before);
  assert.ok(b.card.rows[0].after < b.card.rows[0].before);
  assert.ok(c.card.rows[0].after < c.card.rows[0].before);
  // a date on/after the next payday (12-25 is a holiday, so 12-28) is not in this budget
  const later = plain(await answer({ kind: "simulate", mode: "spend", amount: 5000, date: "2026-12-30" }, data, "2026-12-20"));
  assert.match(later.text, /다음 수입일\(12월 28일\) 이후라/);
  // the payday itself is not "after" it (device run: "12월 22일은 다음 수입일(12월 22일) 이후라")
  const payday = plain(await answer({ kind: "simulate", mode: "spend", amount: 5000, date: "2026-12-28" }, data, "2026-12-20"));
  assert.equal(payday.text, "12월 28일은 다음 수입일이라 이번 예산에는 들어가지 않아요.");
});

// 12-23(수) ~ 12-27(일): 5 days before the next payday (12-25 is a holiday → payday 12-28). Balance 100,000
// entered at 09:00, no fixed costs, plans, savings or card bills, even split unless said otherwise.
async function spendToday(amount, { today = "2026-12-23", spent = 0, plan, fixed = [], preset } = {}) {
  const env = await setup(today);
  env.clock.now = Date.parse(today + "T09:00:00+09:00");
  await env.execute(ledger => ledger.putSettings({ ...settings, balance: 100000, fixedExpenses: fixed }));
  if (preset) await env.execute(ledger => ledger.putDayWeights({ preset }));
  env.clock.now = Date.parse(today + "T12:00:00+09:00");
  if (spent) await env.spend(today, spent, "점심");
  if (plan) {
    const cat = env.id("여가");
    await env.execute(ledger => ledger.createPlan({ title: "약속", amount: plan.amount, categoryId: cat, date: plan.date }));
  }
  await env.execute(ledger => ledger.todayBudget()); // the home's normal read, which records today's daily budget once
  const snapshot = JSON.stringify(await env.store.snapshot());
  const a = plain(await answer({ kind: "simulate", mode: "spend", amount, date: today }, env.data, today));
  assert.equal(JSON.stringify(await env.store.snapshot()), snapshot, "ledger, budget history and plans unchanged");
  return { a, today: await env.execute(ledger => ledger.todayBudget()) };
}
const tomorrowRow = (a) => a.card.rows.find((r) => r.label === "내일 하루 예산");

test("spending today: tomorrow is recomputed from what is left after today's spending", async () => {
  const { a, today } = await spendToday(40000);
  assert.equal(today.dailyBudget, 20000);
  assert.deepEqual(a.card.rows[0], { label: "오늘 쓸 수 있는 돈", before: 20000, after: -20000 });
  // before: 100,000 over 4 days from tomorrow = 25,000 · after: (100,000 - 40,000) / 4 = 15,000
  assert.deepEqual(tomorrowRow(a), { label: "내일 하루 예산", before: 25000, after: 15000 });
  assert.equal(a.direction, "over");
});

test("spending today with an existing expense, a plan and a fixed cost", async () => {
  // already spent 10,000 today: (100,000 - 10,000) / 4 = 22,500 → (100,000 - 40,000) / 4 = 15,000
  assert.deepEqual(tomorrowRow((await spendToday(30000, { spent: 10000 })).a), { label: "내일 하루 예산", before: 22500, after: 15000 });
  // a 20,000 plan on 12-26 is set aside for that day: (60,000 - 20,000) / 4 = 10,000 on a plain day
  assert.deepEqual(tomorrowRow((await spendToday(40000, { plan: { date: "2026-12-26", amount: 20000 } })).a), { label: "내일 하루 예산", before: 20000, after: 10000 });
  // a 10,000 fixed cost on the 26th is reserved too: (60,000 - 10,000) / 4 = 12,500
  assert.deepEqual(tomorrowRow((await spendToday(40000, { fixed: [{ name: "통신비", amount: 10000, day: 26 }] })).a), { label: "내일 하루 예산", before: 22500, after: 12500 });
});

test("spending today with day weights and on the day before payday", async () => {
  // weekend-heavy weights: tomorrow (Thursday) keeps its share of what is left (60% of before, floor)
  const w = tomorrowRow((await spendToday(40000, { preset: "WEEKEND" })).a);
  assert.ok(Math.abs(w.after - Math.floor(w.before * 0.6)) <= 1, JSON.stringify(w));
  // 12-27 is the last day before payday: there is no "tomorrow" in this budget
  const { a } = await spendToday(5000, { today: "2026-12-27" });
  assert.equal(tomorrowRow(a), undefined);
  assert.equal(a.card.rows.length, 1);
});

test("the model's comment may carry no numbers, no false claims and no opposite meaning", () => {
  const ok = "조금 아껴 쓰면 주말까지 여유 있게 갈 수 있어요.";
  assert.equal(n.acceptComment(ok, "room"), ok);
  for (const t of ["천천히 쓰면 충분해요.", "이만큼이면 괜찮아요.", "한 번 줄여 볼까요?", "일일이 적느라 고생했어요."]) assert.equal(n.acceptComment(t, "room"), t);
  assert.equal(n.acceptComment("- **좋아요** 🙂", undefined), "좋아요");
  // Facts: budget 30,000, spent 20,000, left 10,000. Swapped numbers, any number at all → dropped.
  const dropped = [
    "오늘 10,000원을 지출해서 20,000원이 남았어요.", // numbers re-arranged
    "오늘 10000원 남았어요.", // a true number is still not allowed in the comment
    "만 원 남았어요.", // Korean numerals
    "이만 원 정도 썼네요.",
    "삼만원 예산 중에 아직 여유가 있어요.",
    "1만원 남았어요.", // unit changed
    "예산의 33퍼센트를 썼어요.",
    "이번 달 카페에 세 번 갔어요.", // counts are numbers too
    "오천 원 정도 여유가 있어요.",
    "12월 20일까지는 괜찮아요.", // dates are numbers too
    "지출을 기록했어요.", // false completion
    "예정 지출에 넣어 뒀어요.",
    "계좌 연결로 확인해 보세요.",
    "",
  ];
  for (const t of dropped) assert.equal(n.acceptComment(t, "room"), null, t);
  // Opposite meaning: over budget but "남았어요"; spent more but "아꼈어요"; minus sign gone → "여유".
  assert.equal(n.acceptComment("아직 여유가 있어요.", "over"), null);
  assert.equal(n.acceptComment("맥주까지 생각하면 조금 빠듯하겠네.", "room"), null);
  assert.equal(n.acceptComment("오늘은 조금 빠듯해요.", "room"), null);
  assert.equal(n.acceptComment("그 정도면 괜찮을 것 같아."), null);
  assert.equal(n.acceptComment("사용하신 금액은 지출이 있었다는 것을 보여줍니다."), null);
  assert.equal(n.withComment("지출 기록이 없어요.", "지출 기록이 없어요."), "지출 기록이 없어요.");
  assert.equal(n.acceptComment("예산을 조금 넘었어요. 내일 조금 줄여 봐요.", "room"), null);
  assert.equal(n.acceptComment("지난번보다 아꼈어요.", "more"), null);
  assert.equal(n.acceptComment("지난번보다 더 많이 썼네요.", "less"), null);
  assert.equal(n.acceptComment("지난번보다 늘었어요. 카페를 한 번 줄여 볼까요?", "more"), "지난번보다 늘었어요. 카페를 한 번 줄여 볼까요?");
});

function fakeNano(outputs) {
  const calls = [];
  return {
    calls,
    present: true,
    status: async () => "AVAILABLE",
    download: async () => () => {},
    release: async () => {},
    async generate(input) {
      calls.push(input);
      if (input.signal?.aborted) throw Object.assign(new Error("x"), { code: "CANCELLED" });
      const out = outputs.shift() ?? "";
      for (const ch of out.match(/.{1,4}/g) ?? []) input.onChunk?.(ch);
      return out;
    },
  };
}

test("a whole turn: intent JSON → ledger numbers → re-worded reply that keeps them", async () => {
  const { execute, data } = await setup();
  await execute(ledger => ledger.putSettings(settings));
  const today = await execute(ledger => ledger.todayBudget());
  const categories = (await execute(ledger => ledger.listCategories(null))).map((c) => ({ id: c.id, name: c.name, type: c.type }));
  const comment = "지출이 고민되면 같이 살펴보자.";
  const nano = fakeNano(['{"intent":"BUDGET","scope":"today"}', comment]);
  const chunks = [];
  const turn = plain(await runTurn({ text: "지금 내 주머니 사정 어때?", mate: "FRIEND", ctx: { today: "2026-12-20", categories }, data, nano, signal: new AbortController().signal, onChunk: (s) => chunks.push(s) }));
  // The app's sentence with the ledger number comes first, the comment after it.
  assert.equal(turn.reply, `오늘은 ${today.todayAvailable.toLocaleString("en-US")}원까지 쓸 수 있어. 고민 중인 게 있으면 가격을 알려 줘.\n${comment}`);
  assert.equal(turn.answer.card.kind, "budget");
  // Only the app sentence is shown while the comment is written; the checked comment arrives whole.
  assert.deepEqual(chunks, [turn.answer.text]);
  // The ledger rows never go into the prompt; the question goes in as quoted data after the facts.
  assert.doesNotMatch(nano.calls[1].prompt, /occurredAt|memo/);
  // A comment with numbers (even swapped true ones) is dropped, and never shown while streaming.
  const bad = fakeNano(['{"intent":"BUDGET","scope":"today"}', "오늘 999,999원 쓸 수 있어요."]);
  const seen = [];
  const t2 = plain(await runTurn({ text: "나 지금 여유가 있나?", mate: "COACH", ctx: { today: "2026-12-20", categories }, data, nano: bad, signal: new AbortController().signal, onChunk: (s) => seen.push(s) }));
  assert.equal(t2.reply, t2.answer.text);
  assert.ok(seen.every((x) => !x.includes("999")));
});

test("a proposal turn never writes and asks the model only once", async () => {
  const { execute, data, store } = await setup();
  const categories = (await execute(ledger => ledger.listCategories(null))).map((c) => ({ id: c.id, name: c.name, type: c.type }));
  const snapshot = JSON.stringify(await store.snapshot());
  const nano = fakeNano(['{"intent":"RECORD","items":[{"type":"EXPENSE","title":"점심","amount":12000,"category":"식비"},{"title":"저녁","amount":18000,"category":"식비"}]}']);
  const turn = plain(await runTurn({ text: "점심 12000원 저녁 18000원 썼어", mate: "ANALYST", ctx: { today: "2026-12-20", categories }, data, nano, signal: new AbortController().signal }));
  assert.equal(turn.answer.card.kind, "records");
  assert.equal(turn.answer.card.items.length, 2);
  assert.equal(nano.calls.length, 1);
  assert.equal(JSON.stringify(await store.snapshot()), snapshot);
});

test("broken JSON is retried once, then the mate asks again; a cancelled turn rejects", async () => {
  const { execute, data } = await setup();
  const categories = (await execute(ledger => ledger.listCategories(null))).map((c) => ({ id: c.id, name: c.name, type: c.type }));
  const nano = fakeNano(["음...", "모르겠어요"]);
  const t = plain(await runTurn({ text: "점심 12000원", mate: "ANALYST", ctx: { today: "2026-12-20", categories }, data, nano, signal: new AbortController().signal }));
  assert.equal(t.action.kind, "ask");
  assert.equal(nano.calls.length, 2);
  const c = new AbortController();
  c.abort();
  await assert.rejects(runTurn({ text: "오늘 얼마?", mate: "ANALYST", ctx: { today: "2026-12-20", categories }, data, nano: fakeNano([]), signal: c.signal }));
});

test("an empty living budget until payday is not room for a comment", async () => {
  // Device run: with 0원 left Nano added "현재 예산대로 관리하시면 좋을 것 같아요" under a room direction.
  const { execute, data } = await setup();
  await execute(ledger => ledger.putSettings({ ...settings, balance: 0 }));
  const a = await answer({ kind: "budget", scope: "payday" }, data, "2026-12-20");
  assert.match(a.text, /남은 생활비는 0원/);
  assert.equal(a.direction, "over");
  assert.equal(n.acceptComment("아직 여유가 있으니 계획대로 쓰셔도 돼요.", a.direction), null);
  assert.ok(n.acceptComment("수입일까지 지출을 조금 줄여 보는 건 어떨까요.", a.direction));
});
