// The app's checks on Gemini Nano's intent JSON. Model output is MOCKED here (fixed strings): these tests
// prove that wrong, partial or invented model output cannot become a wrong record, not model quality.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTs } = require("./helpers/load-ts.cjs");

const i = loadTs("service/mate/intent.ts");
const plain = (v) => JSON.parse(JSON.stringify(v));
const ctx = {
  today: "2026-12-20",
  categories: [
    { id: 1, name: "식비", type: "EXPENSE" },
    { id: 2, name: "카페", type: "EXPENSE" },
    { id: 3, name: "교통", type: "EXPENSE" },
    { id: 4, name: "여가", type: "EXPENSE" },
    { id: 5, name: "기타", type: "EXPENSE" },
    { id: 6, name: "내 간식", type: "EXPENSE" },
    { id: 10, name: "급여", type: "INCOME" },
    { id: 11, name: "기타 수입", type: "INCOME" },
  ],
};
const run = (json, text, c = ctx) => plain(i.resolve(typeof json === "string" ? i.parseModelJson(json) : json, text, c));

test("JSON is found inside prose and code fences; broken JSON asks again", () => {
  assert.deepEqual(plain(i.parseModelJson('네! ```json\n{"intent":"BUDGET","scope":"today"}\n``` 입니다')), { intent: "BUDGET", scope: "today" });
  assert.equal(i.parseModelJson('{"intent":"RECORD", "items": ['), null);
  assert.equal(i.parseModelJson("모르겠어요"), null);
  assert.equal(run("모르겠어요", "점심 12000원").kind, "ask");
  assert.equal(run({ intent: "DELETE_ALL" }, "다 지워").kind, "ask");
});

test("a record takes the user's amount, never one the model invented", () => {
  const ok = run({ intent: "RECORD", items: [{ type: "EXPENSE", title: "점심", amount: 12000, category: "식비" }] }, "점심 12000원");
  assert.deepEqual(ok.items, [{ type: "EXPENSE", title: "점심", amount: 12000, date: "2026-12-20", categoryId: 1, categoryName: "식비" }]);
  // The model said 15000 but the user said 12000: the user's number wins.
  assert.equal(run({ intent: "RECORD", items: [{ title: "점심", amount: 15000 }] }, "점심 12000원").items[0].amount, 12000);
  // No amount anywhere: ask, do not guess.
  assert.equal(run({ intent: "RECORD", items: [{ title: "점심", amount: 9000 }] }, "점심 먹었어").kind, "ask");
  // 만원 units are read by the app.
  assert.equal(run({ intent: "RECORD", items: [{ title: "편의점" }] }, "편의점 1.2만").items[0].amount, 12000);
});

test("several records become separate cards with the user's amounts in order", () => {
  const r = run({ intent: "RECORD", items: [{ title: "점심", amount: 12000, category: "식비" }, { title: "저녁", category: "식비" }] }, "점심 12000원 저녁 18000원 썼어");
  assert.deepEqual(r.items.map((x) => [x.title, x.amount]), [["점심", 12000], ["저녁", 18000]]);
});

test("dates come from the user's words; a record in the future is refused", () => {
  assert.equal(run({ intent: "RECORD", items: [{ title: "택시", when: "어제" }] }, "어제 택시 8500원").items[0].date, "2026-12-19");
  assert.equal(run({ intent: "RECORD", items: [{ title: "영화", when: "지난주 금요일" }] }, "지난주 금요일에 영화 16000원").items[0].date, "2026-12-11");
  assert.equal(run({ intent: "RECORD", items: [{ title: "영화", when: "내일" }] }, "내일 영화 16000원").kind, "ask");
});

test("categories: exact own name, then the keyword table, then 기타; user-made categories work", () => {
  assert.equal(run({ intent: "RECORD", items: [{ title: "과자", category: "내 간식" }] }, "과자 3000원").items[0].categoryName, "내 간식");
  assert.equal(run({ intent: "RECORD", items: [{ title: "스타벅스", category: "음료" }] }, "스타벅스 5500원").items[0].categoryName, "카페");
  assert.equal(run({ intent: "RECORD", items: [{ title: "알 수 없는 것", category: "없는카테고리" }] }, "뭔가 3000원").items[0].categoryName, "기타");
  assert.equal(run({ intent: "RECORD", items: [{ title: "회식" }] }, "회식 50000원").items[0].categoryName, "여가");
});

test("income is recognised and goes to an income category", () => {
  const r = run({ intent: "RECORD", items: [{ type: "INCOME", title: "월급", amount: 2500000 }] }, "월급 250만원 들어왔어");
  assert.deepEqual([r.items[0].type, r.items[0].amount, r.items[0].categoryName], ["INCOME", 2500000, "급여"]);
});

test("edit: 'last' only for what was just entered; nothing to change asks", () => {
  const r = run({ intent: "EDIT", target: "last", amount: 15000 }, "방금 기록한 거 15000원으로 바꿔줘");
  assert.deepEqual(r, { kind: "edit", target: { last: true }, change: { amount: 15000 } });
  assert.equal(run({ intent: "EDIT", target: "last" }, "방금 거 바꿔줘").kind, "ask");
  const t = run({ intent: "EDIT", target: "커피", targetWhen: "어제", amount: 4000 }, "어제 커피 4000원으로 바꿔줘");
  assert.deepEqual(t.target, { last: false, title: "커피", date: "2026-12-19" });
});

test("plans: future date within 90 days; amount only when the user said one", () => {
  const p = run({ intent: "PLAN", title: "친구들과 술자리", when: "다음 주 금요일", category: "여가" }, "다음 주 금요일 친구랑 술 약속 있어");
  assert.deepEqual(p, { kind: "plan", draft: { title: "친구들과 술자리", date: "2026-12-25", amount: null, categoryId: 4, categoryName: "여가" }, amountGiven: false });
  const given = run({ intent: "PLAN", title: "데이트", when: "이번 주말", amount: 100000 }, "이번 주말 데이트 비용 10만원 잡아줘");
  assert.equal(given.draft.amount, 100000);
  assert.equal(run({ intent: "PLAN", title: "여행", when: "5월 1일" }, "5월 1일 여행").kind, "ask");
  assert.equal(run({ intent: "PLAN", title: "약속" }, "약속 있어").kind, "ask");
});

test("plan edit changes only the last proposed plan", () => {
  const pending = { title: "술자리", date: "2026-12-25", amount: 45000, categoryId: 4, categoryName: "여가" };
  const r = run({ intent: "PLAN_EDIT", when: "토요일" }, "금요일 약속을 토요일로 바꿔줘", { ...ctx, pendingPlan: pending });
  assert.equal(r.draft.date, "2026-12-26");
  assert.equal(r.draft.amount, 45000);
  assert.equal(run({ intent: "PLAN_EDIT", amount: 50000 }, "예상 금액 5만원으로 수정해줘", { ...ctx, pendingPlan: pending }).draft.amount, 50000);
  assert.equal(run({ intent: "PLAN_EDIT", amount: 50000 }, "5만원으로 바꿔줘").kind, "ask");
});

test("budget, simulate and spending questions", () => {
  assert.deepEqual(run({ intent: "BUDGET", scope: "today" }, "오늘 얼마까지 써도 돼?"), { kind: "budget", scope: "today" });
  assert.equal(run({ intent: "BUDGET" }, "다음 월급일까지 하루에 얼마씩 써야 해?").scope, "payday");
  assert.deepEqual(run({ intent: "SIMULATE", kind: "spend", amount: 100000 }, "오늘 10만원짜리 신발 사도 될까?"), { kind: "simulate", mode: "spend", amount: 100000, date: "2026-12-20" });
  assert.equal(run({ intent: "SIMULATE", amount: 300000 }, "이번 달 30만원 남기려면 어떻게 해야 해?").mode, "save");
  assert.equal(run({ intent: "SIMULATE" }, "더 쓰면 어떻게 돼?").kind, "ask");
  const s = run({ intent: "SPENDING", focus: "category", category: "카페" }, "이번 달 카페에 얼마 썼지?");
  assert.deepEqual([s.focus, s.from, s.to, s.categoryName], ["category", "2026-12-01", "2026-12-20", "카페"]);
  assert.equal(run({ intent: "SPENDING", focus: "weird" }, "지난달 지출").from, "2026-11-01");
});
