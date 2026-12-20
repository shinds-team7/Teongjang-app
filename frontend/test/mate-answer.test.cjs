// AI 메이트 answers from the on-device ledger, the narration guard and one whole turn with a MOCKED model.
// Numbers here come from the real ledger code; the model's sentences are fixed test strings.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTs } = require("./helpers/load-ts.cjs");

const stubs = { "expo-modules-core": { requireOptionalNativeModule: () => null } };
const { Store, MemoryPersistence } = loadTs("local/store.ts");
const { createRouter } = loadTs("local/router.ts");
const q = loadTs("local/mate.ts");
const { answer } = loadTs("service/mate/answer.ts", stubs);
const n = loadTs("service/mate/narrate.ts", stubs);
const { runTurn } = loadTs("service/mate/engine.ts", stubs);
const plain = (v) => JSON.parse(JSON.stringify(v));

async function setup(today = "2026-12-20") {
  const clock = { now: Date.parse(today + "T12:00:00+09:00") };
  const store = new Store(new MemoryPersistence());
  const router = createRouter(store, () => clock.now);
  const api = (p, req) => router.handle(p, req);
  const cats = await api("/categories?type=EXPENSE");
  const id = (name) => cats.find((c) => c.name === name).id;
  const spend = (date, amount, title, cat = "식비") =>
    api("/transactions", { method: "POST", body: { type: "EXPENSE", amount, title, categoryId: id(cat), occurredAt: `${date}T12:00:00+09:00` } });
  const data = {
    run: (fn) => store.run((s) => fn(s, router.ledger)),
    today: () => api("/budget/today").catch((e) => (e.code === "BUDGET_NOT_SET" ? null : Promise.reject(e))),
  };
  return { api, store, data, id, spend, clock };
}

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
  assert.match(a.text, /기록이 없는 날은 19일이에요/);
  assert.doesNotMatch(a.text + a.facts.join(" "), /무지출/);
});

test("merchants, busiest days and a habit answer that needs enough records", async () => {
  const { data, spend } = await setup();
  await spend("2026-12-02", 4500, "스타벅스", "카페");
  await spend("2026-12-05", 4500, "스타벅스 ", "카페");
  await spend("2026-12-05", 30000, "점심");
  const m = plain(await answer({ kind: "spending", focus: "merchant", from: "2026-12-01", to: "2026-12-20", label: "이번 달" }, data, "2026-12-20"));
  assert.equal(m.text, "이번 달 가장 자주 결제한 곳은 스타벅스예요.");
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
  const { api, data, store, spend, clock } = await setup();
  // The balance is entered at 09:00; records after that instant are taken off it (policies §2).
  clock.now = Date.parse("2026-12-20T09:00:00+09:00");
  await api("/budget/settings", { method: "PUT", body: settings });
  clock.now = Date.parse("2026-12-20T12:00:00+09:00");
  await spend("2026-12-20", 10000, "점심");
  const before = await api("/budget/today");
  const snapshot = JSON.stringify(await store.snapshot());
  const a = plain(await answer({ kind: "simulate", mode: "spend", amount: 100000, date: "2026-12-20" }, data, "2026-12-20"));
  const b = plain(await answer({ kind: "simulate", mode: "save", amount: 300000, date: null }, data, "2026-12-20"));
  const c = plain(await answer({ kind: "simulate", mode: "spend", amount: 200000, date: "2026-12-24" }, data, "2026-12-20"));
  assert.equal(JSON.stringify(await store.snapshot()), snapshot, "ledger rows unchanged");
  const after = await api("/budget/today");
  assert.equal(after.todayAvailable, before.todayAvailable);
  // spend now: today's room drops by exactly the amount
  assert.deepEqual(a.card.rows[0], { label: "오늘 쓸 수 있는 돈", before: before.todayAvailable, after: before.todayAvailable - 100000 });
  // and the days after share less (same rule as a planned expense today, policies §2)
  assert.ok(a.card.rows[1].after < a.card.rows[1].before);
  assert.ok(b.card.rows[0].after < b.card.rows[0].before);
  assert.ok(c.card.rows[0].after < c.card.rows[0].before);
  // a date on/after the next payday (12-25 is a holiday, so 12-28) is not in this budget
  const later = plain(await answer({ kind: "simulate", mode: "spend", amount: 5000, date: "2026-12-30" }, data, "2026-12-20"));
  assert.match(later.text, /다음 수입일/);
});

test("narration keeps only sentences whose numbers are all in the facts", () => {
  const facts = ["오늘 쓸 수 있는 돈 38,000원", "오늘 하루 예산 50,000원"];
  assert.equal(n.acceptReply("오늘은 **38,000원**까지 쓸 수 있어요.", facts, "F"), "오늘은 **38,000원**까지 쓸 수 있어요.");
  assert.equal(n.acceptReply("오늘은 40,000원까지 쓸 수 있어요.", facts, "F"), "F");
  assert.equal(n.acceptReply("지출을 기록했어요. 38,000원", facts, "F"), "F");
  assert.equal(n.acceptReply("계좌 연결로 확인했어요", facts, "F"), "F");
  assert.equal(n.acceptReply("", facts, "F"), "F");
  assert.equal(n.acceptReply("- 오늘 38,000원 🙂", facts, "F"), "오늘 38,000원");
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
  const { api, data } = await setup();
  await api("/budget/settings", { method: "PUT", body: settings });
  const today = await api("/budget/today");
  const categories = (await api("/categories")).map((c) => ({ id: c.id, name: c.name, type: c.type }));
  const nano = fakeNano(['{"intent":"BUDGET","scope":"today"}', `오늘은 ${today.todayAvailable.toLocaleString("en-US")}원까지 쓸 수 있어요.`]);
  const chunks = [];
  const turn = plain(await runTurn({ text: "오늘 얼마까지 써도 돼?", mate: "FRIEND", ctx: { today: "2026-12-20", categories }, data, nano, signal: new AbortController().signal, onChunk: (s) => chunks.push(s) }));
  assert.equal(turn.reply, `오늘은 ${today.todayAvailable.toLocaleString("en-US")}원까지 쓸 수 있어요.`);
  assert.equal(turn.answer.card.kind, "budget");
  assert.ok(chunks.length > 1, "streamed");
  // The ledger rows never go into the prompt; the question goes in as quoted data after the facts.
  assert.doesNotMatch(nano.calls[1].prompt, /occurredAt|memo/);
  // A reply with an invented number falls back to the app's sentence.
  const bad = fakeNano(['{"intent":"BUDGET","scope":"today"}', "오늘은 999,999원 쓸 수 있어요."]);
  const t2 = plain(await runTurn({ text: "오늘 얼마?", mate: "COACH", ctx: { today: "2026-12-20", categories }, data, nano: bad, signal: new AbortController().signal }));
  assert.equal(t2.reply, t2.answer.text);
});

test("a proposal turn never writes and asks the model only once", async () => {
  const { api, data, store } = await setup();
  const categories = (await api("/categories")).map((c) => ({ id: c.id, name: c.name, type: c.type }));
  const snapshot = JSON.stringify(await store.snapshot());
  const nano = fakeNano(['{"intent":"RECORD","items":[{"type":"EXPENSE","title":"점심","amount":12000,"category":"식비"},{"title":"저녁","amount":18000,"category":"식비"}]}']);
  const turn = plain(await runTurn({ text: "점심 12000원 저녁 18000원 썼어", mate: "ANALYST", ctx: { today: "2026-12-20", categories }, data, nano, signal: new AbortController().signal }));
  assert.equal(turn.answer.card.kind, "records");
  assert.equal(turn.answer.card.items.length, 2);
  assert.equal(nano.calls.length, 1);
  assert.equal(JSON.stringify(await store.snapshot()), snapshot);
});

test("broken JSON is retried once, then the mate asks again; a cancelled turn rejects", async () => {
  const { api, data } = await setup();
  const categories = (await api("/categories")).map((c) => ({ id: c.id, name: c.name, type: c.type }));
  const nano = fakeNano(["음...", "모르겠어요"]);
  const t = plain(await runTurn({ text: "점심 12000원", mate: "ANALYST", ctx: { today: "2026-12-20", categories }, data, nano, signal: new AbortController().signal }));
  assert.equal(t.action.kind, "ask");
  assert.equal(nano.calls.length, 2);
  const c = new AbortController();
  c.abort();
  await assert.rejects(runTurn({ text: "오늘 얼마?", mate: "ANALYST", ctx: { today: "2026-12-20", categories }, data, nano: fakeNano([]), signal: c.signal }));
});
