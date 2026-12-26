// The on-device ledger, driven through the same transaction queue the app uses. Policy cases that the server checked
// through its API (§3 savings, §11 payday income) run here the same way, with a controllable clock.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { loadTs } = require("./helpers/load-ts.cjs");

const { Store, MemoryPersistence } = loadTs("local/store.ts");
const { openLedger } = require("./helpers/ledger.cjs");
const policy = (name) =>
  JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../tests/policy", name + ".json"), "utf8"));

function setup() {
  const clock = { now: Date.parse("2026-10-01T12:00:00+09:00") };
  const persistence = new MemoryPersistence();
  const store = new Store(persistence);
  const { run } = openLedger(store, () => clock.now);
  const noon = (d) => (clock.now = Date.parse(d + "T12:00:00+09:00"));
  return { run, clock, noon, persistence, store };
}

for (const c of policy("seed-money").cases) {
  test("§3 " + c.name, async () => {
    const { run, noon } = setup();
    noon(c.start);
    const s = c.settings;
    await run(ledger => ledger.putSettings({
        balance: s.balance,
        payday: s.payday,
        incomeAmount: 0,
        cardUnpaid: s.cardUnpaid,
        seedBase: s.seedBase,
        fixedExpenses: s.fixed.map((f) => ({ name: "고정지출" + f.day, amount: f.amount, day: f.day })),
        protectedItems: s.protected.map((a) => ({ name: "적금", amount: a })),
      }));
    await run(ledger => ledger.todayBudget());
    noon(c.date);
    const seed = await run(ledger => ledger.seedMoney());
    if (c.pending === null) {
      assert.equal(seed.pending, null);
      return;
    }
    for (const k of ["cycleEnd", "payday", "goalAmount", "allAmount"]) assert.equal(seed.pending[k], c.pending[k], k);
    if (!c.confirm) return;
    const after = await run(ledger => ledger.confirmSeed({ ...c.confirm, cycleEnd: seed.pending.cycleEnd }));
    assert.equal(after.total, c.after.total);
    assert.equal(after.saved, c.after.saved);
    assert.equal(after.pending, null);
    const today = await run(ledger => ledger.todayBudget());
    assert.equal(today.estimatedBalance, c.after.estimatedBalance);
  });
}

for (const c of policy("income").cases) {
  test("§11 " + c.name, async () => {
    const { run, noon } = setup();
    noon(c.start);
    await run(ledger => ledger.putSettings({
        balance: c.settings.balance,
        payday: c.settings.payday,
        incomeAmount: c.settings.incomeAmount,
        cardUnpaid: 0,
        seedBase: 0,
        fixedExpenses: [],
        protectedItems: [],
      }));
    if (c.manual) {
      const [category] = await run(ledger => ledger.listCategories("INCOME"));
      for (const m of c.manual) {
        noon(m.date);
        await run(ledger => ledger.createTransaction({ type: "INCOME", amount: m.amount, categoryId: category.id, title: "월급", occurredAt: m.date + "T12:00:00+09:00" }));
      }
    }
    for (const v of c.visits ?? []) {
      noon(v);
      await run(ledger => ledger.todayBudget());
    }
    noon(c.date);
    await run(ledger => ledger.todayBudget());
    const incomes = async () =>
      (await run(ledger => ledger.listTransactions({ from: c.start, to: c.date, type: "INCOME" }))).items;
    if (c.deleteAuto) for (const t of await incomes()) await run(ledger => ledger.deleteTransaction(t.id));
    const today = await run(ledger => ledger.todayBudget());
    const actual = (await incomes()).map((t) => t.occurredAt.slice(0, 10) + " " + t.amount).sort();
    assert.deepEqual(actual, c.incomes.map((i) => i.date + " " + i.amount).sort());
    assert.equal(today.estimatedBalance, c.estimatedBalance);
  });
}

test("first launch creates default categories and the welcome coins once", async () => {
  const { run } = setup();
  const [cats, again] = await Promise.all([run(ledger => ledger.listCategories(null)), run(ledger => ledger.listCategories(null))]);
  assert.equal(cats.length, 18);
  assert.deepEqual(again, cats);
  assert.equal(cats[0].name, "식비");
  assert.equal((await run(ledger => ledger.walletResponse())).balance, 500);
  const me = await run(ledger => ledger.me());
  assert.equal(me.onboarded, false);
});

test("budget is required before today; settings mark onboarding done", async () => {
  const { run } = setup();
  await assert.rejects(run(ledger => ledger.todayBudget()), (e) => e.code === "BUDGET_NOT_SET");
  await run(ledger => ledger.putSettings({ balance: 100000, payday: 25, incomeAmount: 0 }));
  assert.equal((await run(ledger => ledger.me())).onboarded, true);
  const t = await run(ledger => ledger.todayBudget());
  assert.equal(t.estimatedBalance, 100000);
});

test("validation errors use the server's messages and fields", async () => {
  const { run } = setup();
  await assert.rejects(run(ledger => ledger.putSettings({ payday: 25, incomeAmount: 0 })), (e) => {
    assert.equal(e.code, "VALIDATION_FAILED");
    assert.deepEqual({ ...e.fields }, { balance: "현재 잔액을 입력해 주세요" });
    return true;
  });
  const [food] = await run(ledger => ledger.listCategories("EXPENSE"));
  await assert.rejects(
    run(ledger => ledger.createTransaction({ type: "INCOME", amount: 1, categoryId: food.id, title: "x" })),
    (e) => e.fields.categoryId === "지출·수입에 맞는 카테고리를 골라 주세요",
  );
  await assert.rejects(run(ledger => ledger.listTransactions({ from: "2026-01-01", to: "2027-01-02" })), (e) => e.fields.to.includes("366"));
});

test("replaying a prepared payment after restart only saves once and keeps a separate purchase", async () => {
  const { run, persistence, clock } = setup();
  const [food] = await run(ledger => ledger.listCategories("EXPENSE"));
  const body = { type: "EXPENSE", amount: 5000, categoryId: food.id, title: "가상카페",
    occurredAt: "2026-10-01T11:55:00+09:00", memo: "카드 결제 알림에서 자동 기록" };
  const req = { key: "a".repeat(64), body };
  const saved = await run(ledger => ledger.createTransaction(req.body, req.key));
  const reopened = openLedger(new Store(persistence), () => clock.now).run;
  assert.equal((await reopened(ledger => ledger.createTransaction(req.body, req.key))).id, saved.id);
  const other = await reopened(ledger => ledger.createTransaction({ ...body, occurredAt: "2026-10-01T11:59:00+09:00" }, "b".repeat(64)));
  assert.notEqual(other.id, saved.id);
  const list = await reopened(ledger => ledger.listTransactions({ from: "2026-10-01", to: "2026-10-01" }));
  assert.equal(list.items.length, 2);
});

test("transactions: idempotency key, patch memo, delete, category move on delete", async () => {
  const { run } = setup();
  const [food] = await run(ledger => ledger.listCategories("EXPENSE"));
  const body = { type: "EXPENSE", amount: 8000, categoryId: food.id, title: " 점심 ", memo: "  " };
  const a = await run(ledger => ledger.createTransaction(body, "k1"));
  const b = await run(ledger => ledger.createTransaction(body, "k1"));
  assert.equal(a.id, b.id);
  assert.equal(a.title, "점심");
  assert.equal(a.memo, null);
  const patched = await run(ledger => ledger.updateTransaction(a.id, { memo: "회사 앞" }));
  assert.equal(patched.memo, "회사 앞");
  assert.equal((await run(ledger => ledger.updateTransaction(a.id, { amount: 9000 }))).memo, "회사 앞");
  await run(ledger => ledger.deleteCategory(food.id));
  const moved = await run(ledger => ledger.getTransaction(a.id));
  assert.equal(moved.category.name, "기타");
  await run(ledger => ledger.deleteTransaction(a.id));
  await assert.rejects(run(ledger => ledger.getTransaction(a.id)), (e) => e.code === "NOT_FOUND");
});

test("a failed save leaves memory unchanged; requests run one at a time", async () => {
  const { run, persistence } = setup();
  const [food] = await run(ledger => ledger.listCategories("EXPENSE"));
  persistence.fail = true;
  await assert.rejects(run(ledger => ledger.createTransaction({ type: "EXPENSE", amount: 1, categoryId: food.id, title: "x" })));
  persistence.fail = false;
  assert.equal((await run(ledger => ledger.listTransactions({ from: "2026-10-01", to: "2026-10-01" }))).items.length, 0);
  // Reload from storage gives the same data.
  const store2 = new Store(persistence);
  const again = openLedger(store2, () => Date.parse("2026-10-01T12:00:00+09:00")).run;
  assert.equal((await again(ledger => ledger.listCategories(null))).length, 18);
});

test("fixed expenses are posted once, not again after deletion, and replace a matching manual entry", async () => {
  const { run, noon } = setup();
  noon("2026-10-10");
  await run(ledger => ledger.putSettings({ balance: 500000, payday: 25, incomeAmount: 0, fixedExpenses: [{ name: "월세", amount: 300000, day: 15 }, { name: "통신", amount: 50000, day: 20 }] }));
  const [food] = await run(ledger => ledger.listCategories("EXPENSE"));
  noon("2026-10-20");
  await run(ledger => ledger.createTransaction({ type: "EXPENSE", amount: 50000, categoryId: food.id, title: "통신", occurredAt: "2026-10-20T09:00:00+09:00" }));
  await run(ledger => ledger.todayBudget());
  let list = (await run(ledger => ledger.listTransactions({ from: "2026-10-01", to: "2026-10-31" }))).items;
  assert.deepEqual(list.map((t) => [t.title, t.fromFixed]).sort(), [["월세", true], ["통신", false]]);
  const rent = list.find((t) => t.title === "월세");
  await run(ledger => ledger.deleteTransaction(rent.id));
  await run(ledger => ledger.todayBudget());
  list = (await run(ledger => ledger.listTransactions({ from: "2026-10-01", to: "2026-10-31" }))).items;
  assert.equal(list.length, 1);
  const t = await run(ledger => ledger.todayBudget());
  assert.equal(t.reservedFixed, 0);
});

test("savings corrections preserve history and equipped outfits across restart without attendance or duplicate rewards", async () => {
  const { run, persistence, clock } = setup();
  await run(ledger => ledger.putSettings({ balance: 100000, payday: 25, incomeAmount: 0 }));
  const first = await run(ledger => ledger.checkIn());
  await run(ledger => ledger.ack({ ids: first.rewards.map(r => r.id) }));
  await run(ledger => ledger.purchase("outfit-03"));
  await run(ledger => ledger.equip({ outfitId: "outfit-03" }));
  await run(ledger => ledger.transferSeed({ amount: 5000 }));
  const before = await run(ledger => ledger.todayBudget());
  const correction = { total: 3000 };
  await run(ledger => ledger.setSeedTotal(correction));
  const reopened = openLedger(new Store(persistence), () => clock.now).run;
  const seed = await reopened(ledger => ledger.seedMoney());
  assert.equal(seed.total, 3000);
  assert.deepEqual(seed.entries.map(e => [e.choice, e.amount]), [["ADJUSTMENT", -2000], ["EXTRA", 5000]]);
  assert.deepEqual(await reopened(ledger => ledger.setSeedTotal(correction)), seed);
  assert.deepEqual(await reopened(ledger => ledger.todayBudget()), before);
  assert.equal((await reopened(ledger => ledger.outfits())).equippedOutfitId, "outfit-03");
  assert.deepEqual((await reopened(ledger => ledger.checkIn())).rewards, []);
  assert.equal((await reopened(ledger => ledger.walletResponse())).balance, 300);
});

test("coins: check-in, attendance, ad reward and bonus, purchase, equip, ledger", async () => {
  const { run, noon, clock } = setup();
  noon("2026-10-01");
  const first = await run(ledger => ledger.checkIn());
  assert.deepEqual(first.rewards.map((r) => [r.reason, r.amount]), [["SIGNUP_GIFT", 500]]);
  await run(ledger => ledger.ack({ ids: first.rewards.map((r) => r.id) }));
  assert.equal((await run(ledger => ledger.checkIn())).rewards.length, 0);
  const att = await run(ledger => ledger.attend());
  assert.equal(att.rewarded, 5);
  assert.equal((await run(ledger => ledger.attend())).rewarded, 0);
  await assert.rejects(run(ledger => ledger.adBonus({ requestId: "req-00001", watchedSeconds: 31 })), (e) => e.code === "AD_NOT_REWARDED");
  assert.equal((await run(ledger => ledger.rewardAd({ requestId: "ad-000001" }))).rewarded, true);
  assert.equal((await run(ledger => ledger.rewardAd({ requestId: "ad-000001" }))).rewarded, false);
  const bonus = await run(ledger => ledger.adBonus({ requestId: "req-00001", watchedSeconds: 31 }));
  assert.equal(bonus.total, 20);
  for (const id of ["ad-000002", "ad-000003", "ad-000004"]) await run(ledger => ledger.rewardAd({ requestId: id }));
  assert.equal((await run(ledger => ledger.walletResponse())).ad.rewardedToday, 3);
  clock.now += 2.5 * 3600_000;
  const collected = await run(ledger => ledger.collect());
  assert.equal(collected.collected, 2);
  const bought = await run(ledger => ledger.purchase("outfit-03"));
  assert.equal(bought.items.find((o) => o.id === "outfit-03").owned, true);
  await assert.rejects(run(ledger => ledger.purchase("outfit-03")), (e) => e.code === "OUTFIT_OWNED");
  await assert.rejects(run(ledger => ledger.equip({ outfitId: "costume-lv3" })), (e) => e.code === "OUTFIT_LOCKED");
  assert.equal((await run(ledger => ledger.equip({ outfitId: "outfit-03" }))).equippedOutfitId, "outfit-03");
  const ledger = await run(ledger => ledger.coinLedger({ limit: 2 }));
  assert.equal(ledger.items.length, 2);
  assert.equal(ledger.items[0].reason, "PURCHASE");
  assert.ok(ledger.nextBefore);
  const nextPage = await run(book => book.coinLedger({ before: ledger.nextBefore, limit: 2 }));
  assert.ok(nextPage.items.length > 0);
  assert.ok(nextPage.items.every(row => row.id < ledger.nextBefore));
  for (const invalid of [{ before: -1 }, { before: 0.5 }, { limit: 0 }, { limit: 101 }, { limit: NaN }]) {
    await assert.rejects(run(book => book.coinLedger(invalid)), (e) => e.code === "VALIDATION_FAILED");
  }
  // 500 + 5 + 10 + 10 + 20 + 2 - 200
  assert.equal((await run(ledger => ledger.walletResponse())).balance, 347);
});

test("data reset wipes everything", async () => {
  const { run, store } = setup();
  await run(ledger => ledger.putSettings({ balance: 1, payday: 1, incomeAmount: 0 }));
  await store.wipe();
  await assert.rejects(run(ledger => ledger.getSettings()), (e) => e.code === "BUDGET_NOT_SET");
  assert.equal((await run(ledger => ledger.me())).onboarded, false);
});

test("store where/scan read without exposing stored rows and copy only what they return", async () => {
  const { Store, MemoryPersistence } = loadTs("local/store.ts");
  const store = new Store(new MemoryPersistence());
  await store.run((s) => { for (let i = 1; i <= 5; i++) s.put("transactions", i, { id: i, amount: i * 100 }); });
  await store.run((s) => {
    const kept = s.where("transactions", (t) => t.amount >= 300);
    assert.deepEqual(JSON.parse(JSON.stringify(kept.map((t) => t.id))), [3, 4, 5]);
    kept[0].amount = 1; // a copy: the stored row stays
    assert.equal(s.get("transactions", 3).amount, 300);
    let total = 0;
    s.scan("transactions", (t) => { total += t.amount; });
    assert.equal(total, 1500);
    assert.equal(s.count("transactions"), 5);
  });
});
