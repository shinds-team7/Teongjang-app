// The on-device ledger, driven through the same API paths the app uses. Policy cases that the server checked
// through its API (§3 savings, §11 payday income) run here the same way, with a controllable clock.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { loadTs } = require("./helpers/load-ts.cjs");

const { Store, MemoryPersistence } = loadTs("local/store.ts");
const { createRouter } = loadTs("local/router.ts");
const policy = (name) =>
  JSON.parse(fs.readFileSync(path.resolve(__dirname, "../../tests/policy", name + ".json"), "utf8"));

function setup() {
  const clock = { now: Date.parse("2026-10-01T12:00:00+09:00") };
  const persistence = new MemoryPersistence();
  const store = new Store(persistence);
  const { handle } = createRouter(store, () => clock.now);
  const api = (p, req) => handle(p, req);
  const noon = (d) => (clock.now = Date.parse(d + "T12:00:00+09:00"));
  return { api, clock, noon, persistence, store };
}

for (const c of policy("seed-money").cases) {
  test("§3 " + c.name, async () => {
    const { api, noon } = setup();
    noon(c.start);
    const s = c.settings;
    await api("/budget/settings", {
      method: "PUT",
      body: {
        balance: s.balance,
        payday: s.payday,
        incomeAmount: 0,
        cardUnpaid: s.cardUnpaid,
        seedBase: s.seedBase,
        fixedExpenses: s.fixed.map((f) => ({ name: "고정지출" + f.day, amount: f.amount, day: f.day })),
        protectedItems: s.protected.map((a) => ({ name: "적금", amount: a })),
      },
    });
    await api("/budget/today");
    noon(c.date);
    const seed = await api("/budget/seed-money");
    if (c.pending === null) {
      assert.equal(seed.pending, null);
      return;
    }
    for (const k of ["cycleEnd", "payday", "goalAmount", "allAmount"]) assert.equal(seed.pending[k], c.pending[k], k);
    if (!c.confirm) return;
    const after = await api("/budget/seed-money/entries", {
      method: "POST",
      body: { ...c.confirm, cycleEnd: seed.pending.cycleEnd },
    });
    assert.equal(after.total, c.after.total);
    assert.equal(after.saved, c.after.saved);
    assert.equal(after.pending, null);
    const today = await api("/budget/today");
    assert.equal(today.estimatedBalance, c.after.estimatedBalance);
  });
}

for (const c of policy("income").cases) {
  test("§11 " + c.name, async () => {
    const { api, noon } = setup();
    noon(c.start);
    await api("/budget/settings", {
      method: "PUT",
      body: {
        balance: c.settings.balance,
        payday: c.settings.payday,
        incomeAmount: c.settings.incomeAmount,
        cardUnpaid: 0,
        seedBase: 0,
        fixedExpenses: [],
        protectedItems: [],
      },
    });
    if (c.manual) {
      const [category] = await api("/categories?type=INCOME");
      for (const m of c.manual) {
        noon(m.date);
        await api("/transactions", {
          method: "POST",
          body: { type: "INCOME", amount: m.amount, categoryId: category.id, title: "월급", occurredAt: m.date + "T12:00:00+09:00" },
        });
      }
    }
    for (const v of c.visits ?? []) {
      noon(v);
      await api("/budget/today");
    }
    noon(c.date);
    await api("/budget/today");
    const incomes = async () =>
      (await api(`/transactions?from=${c.start}&to=${c.date}&type=INCOME`)).items;
    if (c.deleteAuto) for (const t of await incomes()) await api("/transactions/" + t.id, { method: "DELETE" });
    const today = await api("/budget/today");
    const actual = (await incomes()).map((t) => t.occurredAt.slice(0, 10) + " " + t.amount).sort();
    assert.deepEqual(actual, c.incomes.map((i) => i.date + " " + i.amount).sort());
    assert.equal(today.estimatedBalance, c.estimatedBalance);
  });
}

test("first launch creates default categories and the welcome coins once", async () => {
  const { api } = setup();
  const [cats, again] = await Promise.all([api("/categories"), api("/categories")]);
  assert.equal(cats.length, 18);
  assert.deepEqual(again, cats);
  assert.equal(cats[0].name, "식비");
  assert.equal((await api("/coins")).balance, 500);
  const me = await api("/me");
  assert.equal(me.onboarded, false);
});

test("budget is required before today; settings mark onboarding done", async () => {
  const { api } = setup();
  await assert.rejects(api("/budget/today"), (e) => e.code === "BUDGET_NOT_SET");
  await api("/budget/settings", { method: "PUT", body: { balance: 100000, payday: 25, incomeAmount: 0 } });
  assert.equal((await api("/me")).onboarded, true);
  const t = await api("/budget/today");
  assert.equal(t.estimatedBalance, 100000);
});

test("validation errors use the server's messages and fields", async () => {
  const { api } = setup();
  await assert.rejects(api("/budget/settings", { method: "PUT", body: { payday: 25, incomeAmount: 0 } }), (e) => {
    assert.equal(e.code, "VALIDATION_FAILED");
    assert.deepEqual({ ...e.fields }, { balance: "현재 잔액을 입력해 주세요" });
    return true;
  });
  const [food] = await api("/categories?type=EXPENSE");
  await assert.rejects(
    api("/transactions", { method: "POST", body: { type: "INCOME", amount: 1, categoryId: food.id, title: "x" } }),
    (e) => e.fields.categoryId === "지출·수입에 맞는 카테고리를 골라 주세요",
  );
  await assert.rejects(api("/transactions?from=2026-01-01&to=2027-01-02"), (e) => e.fields.to.includes("366"));
});

test("replaying a prepared payment after restart only saves once and keeps a separate purchase", async () => {
  const { api, persistence, clock } = setup();
  const [food] = await api("/categories?type=EXPENSE");
  const body = { type: "EXPENSE", amount: 5000, categoryId: food.id, title: "가상카페",
    occurredAt: "2026-10-01T11:55:00+09:00", memo: "카드 결제 알림에서 자동 기록" };
  const req = { method: "POST", key: "a".repeat(64), body };
  const saved = await api("/transactions", req);
  const reopened = createRouter(new Store(persistence), () => clock.now).handle;
  assert.equal((await reopened("/transactions", req)).id, saved.id);
  const other = await reopened("/transactions", { ...req, key: "b".repeat(64),
    body: { ...body, occurredAt: "2026-10-01T11:59:00+09:00" } });
  assert.notEqual(other.id, saved.id);
  const list = await reopened("/transactions?from=2026-10-01&to=2026-10-01");
  assert.equal(list.items.length, 2);
});

test("transactions: idempotency key, patch memo, delete, category move on delete", async () => {
  const { api } = setup();
  const [food] = await api("/categories?type=EXPENSE");
  const body = { type: "EXPENSE", amount: 8000, categoryId: food.id, title: " 점심 ", memo: "  " };
  const a = await api("/transactions", { method: "POST", body, key: "k1" });
  const b = await api("/transactions", { method: "POST", body, key: "k1" });
  assert.equal(a.id, b.id);
  assert.equal(a.title, "점심");
  assert.equal(a.memo, null);
  const patched = await api("/transactions/" + a.id, { method: "PATCH", body: { memo: "회사 앞" } });
  assert.equal(patched.memo, "회사 앞");
  assert.equal((await api("/transactions/" + a.id, { method: "PATCH", body: { amount: 9000 } })).memo, "회사 앞");
  await api("/categories/" + food.id, { method: "DELETE" });
  const moved = await api("/transactions/" + a.id);
  assert.equal(moved.category.name, "기타");
  await api("/transactions/" + a.id, { method: "DELETE" });
  await assert.rejects(api("/transactions/" + a.id), (e) => e.code === "NOT_FOUND");
});

test("a failed save leaves memory unchanged; requests run one at a time", async () => {
  const { api, persistence } = setup();
  const [food] = await api("/categories?type=EXPENSE");
  persistence.fail = true;
  await assert.rejects(api("/transactions", { method: "POST", body: { type: "EXPENSE", amount: 1, categoryId: food.id, title: "x" } }));
  persistence.fail = false;
  assert.equal((await api("/transactions?from=2026-10-01&to=2026-10-01")).items.length, 0);
  // Reload from storage gives the same data.
  const store2 = new Store(persistence);
  const again = createRouter(store2, () => Date.parse("2026-10-01T12:00:00+09:00")).handle;
  assert.equal((await again("/categories")).length, 18);
});

test("fixed expenses are posted once, not again after deletion, and replace a matching manual entry", async () => {
  const { api, noon } = setup();
  noon("2026-10-10");
  await api("/budget/settings", {
    method: "PUT",
    body: { balance: 500000, payday: 25, incomeAmount: 0, fixedExpenses: [{ name: "월세", amount: 300000, day: 15 }, { name: "통신", amount: 50000, day: 20 }] },
  });
  const [food] = await api("/categories?type=EXPENSE");
  noon("2026-10-20");
  await api("/transactions", { method: "POST", body: { type: "EXPENSE", amount: 50000, categoryId: food.id, title: "통신", occurredAt: "2026-10-20T09:00:00+09:00" } });
  await api("/budget/today");
  let list = (await api("/transactions?from=2026-10-01&to=2026-10-31")).items;
  assert.deepEqual(list.map((t) => [t.title, t.fromFixed]).sort(), [["월세", true], ["통신", false]]);
  const rent = list.find((t) => t.title === "월세");
  await api("/transactions/" + rent.id, { method: "DELETE" });
  await api("/budget/today");
  list = (await api("/transactions?from=2026-10-01&to=2026-10-31")).items;
  assert.equal(list.length, 1);
  const t = await api("/budget/today");
  assert.equal(t.reservedFixed, 0);
});

test("savings corrections preserve history and equipped outfits across restart without attendance or duplicate rewards", async () => {
  const { api, persistence, clock } = setup();
  await api("/budget/settings", { method: "PUT", body: { balance: 100000, payday: 25, incomeAmount: 0 } });
  const post = { method: "POST" };
  const first = await api("/coins/check-in", post);
  await api("/coins/rewards/ack", { ...post, body: { ids: first.rewards.map(r => r.id) } });
  await api("/outfits/outfit-03/purchase", post);
  await api("/outfits/equipped", { method: "PUT", body: { outfitId: "outfit-03" } });
  await api("/budget/seed-money/transfers", { ...post, body: { amount: 5000 } });
  const before = await api("/budget/today");
  const correction = { method: "PUT", body: { total: 3000 } };
  await api("/budget/seed-money/total", correction);
  const reopened = createRouter(new Store(persistence), () => clock.now).handle;
  const seed = await reopened("/budget/seed-money");
  assert.equal(seed.total, 3000);
  assert.deepEqual(seed.entries.map(e => [e.choice, e.amount]), [["ADJUSTMENT", -2000], ["EXTRA", 5000]]);
  assert.deepEqual(await reopened("/budget/seed-money/total", correction), seed);
  assert.deepEqual(await reopened("/budget/today"), before);
  assert.equal((await reopened("/outfits")).equippedOutfitId, "outfit-03");
  assert.deepEqual((await reopened("/coins/check-in", post)).rewards, []);
  assert.equal((await reopened("/coins")).balance, 300);
});

test("coins: check-in, attendance, ad reward and bonus, purchase, equip, ledger", async () => {
  const { api, noon, clock } = setup();
  noon("2026-10-01");
  const first = await api("/coins/check-in", { method: "POST" });
  assert.deepEqual(first.rewards.map((r) => [r.reason, r.amount]), [["SIGNUP_GIFT", 500]]);
  await api("/coins/rewards/ack", { method: "POST", body: { ids: first.rewards.map((r) => r.id) } });
  assert.equal((await api("/coins/check-in", { method: "POST" })).rewards.length, 0);
  const att = await api("/coins/attendance", { method: "POST" });
  assert.equal(att.rewarded, 5);
  assert.equal((await api("/coins/attendance", { method: "POST" })).rewarded, 0);
  await assert.rejects(api("/coins/ad-bonus", { method: "POST", body: { requestId: "req-00001", watchedSeconds: 31 } }), (e) => e.code === "AD_NOT_REWARDED");
  assert.equal((await api("/coins/ad-reward", { method: "POST", body: { requestId: "ad-000001" } })).rewarded, true);
  assert.equal((await api("/coins/ad-reward", { method: "POST", body: { requestId: "ad-000001" } })).rewarded, false);
  const bonus = await api("/coins/ad-bonus", { method: "POST", body: { requestId: "req-00001", watchedSeconds: 31 } });
  assert.equal(bonus.total, 20);
  for (const id of ["ad-000002", "ad-000003", "ad-000004"]) await api("/coins/ad-reward", { method: "POST", body: { requestId: id } });
  assert.equal((await api("/coins")).ad.rewardedToday, 3);
  clock.now += 2.5 * 3600_000;
  const collected = await api("/coins/collect", { method: "POST" });
  assert.equal(collected.collected, 2);
  const bought = await api("/outfits/outfit-03/purchase", { method: "POST" });
  assert.equal(bought.items.find((o) => o.id === "outfit-03").owned, true);
  await assert.rejects(api("/outfits/outfit-03/purchase", { method: "POST" }), (e) => e.code === "OUTFIT_OWNED");
  await assert.rejects(api("/outfits/equipped", { method: "PUT", body: { outfitId: "costume-lv3" } }), (e) => e.code === "OUTFIT_LOCKED");
  assert.equal((await api("/outfits/equipped", { method: "PUT", body: { outfitId: "outfit-03" } })).equippedOutfitId, "outfit-03");
  const ledger = await api("/coins/ledger?limit=2");
  assert.equal(ledger.items.length, 2);
  assert.equal(ledger.items[0].reason, "PURCHASE");
  assert.ok(ledger.nextBefore);
  // 500 + 5 + 10 + 10 + 20 + 2 - 200
  assert.equal((await api("/coins")).balance, 347);
});

test("paused features answer UPDATING; data reset wipes everything", async () => {
  const { api } = setup();
  await assert.rejects(api("/chat/messages", { method: "POST", body: {} }), (e) => e.code === "UPDATING");
  await api("/budget/settings", { method: "PUT", body: { balance: 1, payday: 1, incomeAmount: 0 } });
  await api("/me", { method: "DELETE" });
  await assert.rejects(api("/budget/settings"), (e) => e.code === "BUDGET_NOT_SET");
  assert.equal((await api("/me")).onboarded, false);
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
