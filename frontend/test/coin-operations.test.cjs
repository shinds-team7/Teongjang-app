// Coin and costume operations the screens call (src/service/coinApi.ts), on the real ledger with a fixed clock:
// same answers and rows as direct ledger calls, one payment per reward, and nothing kept when a save fails (docs/coin-plan.md).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTs } = require("./helpers/load-ts.cjs");

const { MemoryPersistence, Store } = loadTs("local/store.ts");
const { openLedger } = require("./helpers/ledger.cjs");
const at = (s) => Date.parse(s + "+09:00");
const plain = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
const saved = (disk, col) =>
  plain([...disk.rows].filter(([k]) => k.startsWith(col + "\u0000")).map(([, v]) => v));
const everything = (disk) => plain([...disk.rows].sort(([a], [b]) => (a < b ? -1 : 1)));
const wallet = (disk) => plain(disk.rows.get("single\u0000wallet"));
const code = (c) => (e) => e.code === c;

function setup(t, now = "2026-12-01T09:00:00") {
  const clock = { now: at(now) };
  t.mock.method(Date, "now", () => clock.now);
  const disk = new MemoryPersistence();
  // open() again is an app restart over the same saved rows.
  const open = () =>
    loadTs("service/coinApi.ts", { "./persist": { persistence: disk }, "react-native": { Platform: { OS: "android" } } });
  return { coins: open(), reopen: open, disk, clock, go: (s) => (clock.now = at(s)) };
}
const views = async (c) =>
  plain([await c.getWallet(), await c.getLedger(), await c.getAttendance(), await c.getOutfits()]);
/** Memory and saved rows agree: a restarted app shows the same as the running one. */
const assertSynced = async (coins, reopen) => assert.deepEqual(await views(coins), await views(reopen()));

test("typed operations give the same answers and save the same rows as the ledger", async (t) => {
  const { coins, disk, clock } = setup(t);
  const reference = new MemoryPersistence();
  const { run } = openLedger(new Store(reference), () => clock.now);
  const steps = [
    [() => coins.getWallet(), ledger => ledger.walletResponse()],
    [() => coins.checkIn(), ledger => ledger.checkIn()],
    [() => coins.ackRewards([1]), ledger => ledger.ack({ ids: [1] })],
    [() => coins.getAttendance(), ledger => ledger.attendance()],
    [() => coins.attend(), ledger => ledger.attend()],
    [() => coins.grantAdReward("ad-000001"), ledger => ledger.rewardAd({ requestId: "ad-000001" })],
    [() => coins.claimAdBonus("ad-000001", 31), ledger => ledger.adBonus({ requestId: "ad-000001", watchedSeconds: 31 })],
    [() => coins.collectCoins(), ledger => ledger.collect()],
    [() => coins.getOutfits(), ledger => ledger.outfits()],
    [() => coins.purchaseOutfit("outfit-03"), ledger => ledger.purchase("outfit-03")],
    [() => coins.equipOutfit("outfit-03"), ledger => ledger.equip({ outfitId: "outfit-03" })],
    [() => coins.equipOutfit(null), ledger => ledger.equip({ outfitId: null })],
    [() => coins.getLedger(), ledger => ledger.coinLedger()],
    [() => coins.getLedger(3), ledger => ledger.coinLedger({ before: 3 })],
  ];
  for (const [direct, read] of steps) {
    clock.now += 40 * 60_000;
    assert.deepEqual(plain(await direct()), plain(await run(read)));
    assert.deepEqual(everything(disk), everything(reference));
  }
  for (const [direct, read] of [
    [() => coins.purchaseOutfit("outfit-03"), ledger => ledger.purchase("outfit-03")],
    [() => coins.purchaseOutfit("costume-lv2"), ledger => ledger.purchase("costume-lv2")],
    [() => coins.grantAdReward("short"), ledger => ledger.rewardAd({ requestId: "short" })],
  ]) {
    const expected = await run(read).catch((e) => e);
    await assert.rejects(direct(), (e) => e.code === expected.code && e.message === expected.message);
  }
  assert.deepEqual(everything(disk), everything(reference));
});

test("editing an answer does not change the ledger", async (t) => {
  const { coins } = setup(t);
  await coins.checkIn();
  const before = await views(coins);
  const [w, page, , list] = [await coins.getWallet(), await coins.getLedger(), 0, await coins.getOutfits()];
  w.balance = w.passive.collectedToday = 9999;
  page.items[0].amount = 9999;
  list.items[0].name = list.items[7].price = 0;
  assert.deepEqual(await views(coins), before);
});

test("attendance pays once a Seoul day, even when two screens ask together or the app restarts", async (t) => {
  const { coins, reopen, disk, clock, go } = setup(t, "2026-12-01T23:59:59.999");
  const both = await Promise.all([coins.attend(), coins.attend()]);
  assert.deepEqual(both.map((r) => r.rewarded), [5, 0]);
  assert.equal((await reopen().attend()).rewarded, 0);
  clock.now += 1;
  const app = reopen();
  assert.equal((await app.getAttendance()).checkedToday, false);
  assert.equal((await app.attend()).rewarded, 5);
  // Total days 3..8 pay 10, 5, 5, 5, the costume only, 5 (coin-plan §1).
  const paid = [];
  for (let day = 3; day <= 8; day++) {
    go(`2026-12-0${day}T09:00:00`);
    const [r] = await Promise.all([app.attend(), app.attend()]);
    paid.push([r.rewarded, r.outfitId]);
  }
  assert.deepEqual(paid, [[10, null], [5, null], [5, null], [5, null], [0, "outfit-06"], [5, null]]);
  assert.equal(saved(disk, "coins").filter((c) => c.reason === "ATTENDANCE").length, 8);
  assert.deepEqual(saved(disk, "outfits").map((o) => o.outfitId), ["outfit-06"]);
  assert.equal(wallet(disk).balance, 540);
  await assertSynced(app, reopen);
});

test("yesterday's budget bonus is given once, by the first check-in after midnight", async (t) => {
  const { coins, reopen, disk, go } = setup(t);
  await coins.checkIn();
  disk.rows.set("dailyBudgets\u00002026-12-01", { date: "2026-12-01", dailyBudget: 10000 });
  go("2026-12-02T00:00:00");
  const app = reopen();
  await Promise.all([app.checkIn(), app.checkIn()]);
  await reopen().checkIn();
  const bonus = saved(disk, "coins").filter((c) => c.reason === "BUDGET_BONUS");
  assert.deepEqual(bonus.map((c) => [c.refKey, c.amount]), [["2026-12-01", 5]]);
  assert.equal(wallet(disk).balance, 505);
});

test("hourly coins are collected once and stop at 10 a day", async (t) => {
  const { coins, disk, clock } = setup(t, "2026-12-01T00:00:00");
  await coins.checkIn();
  clock.now += 3 * 3600_000;
  const both = await Promise.all([coins.collectCoins(), coins.collectCoins()]);
  assert.deepEqual(both.map((r) => r.collected), [3, 0]);
  clock.now += 20 * 3600_000;
  assert.equal((await coins.collectCoins()).collected, 7);
  clock.now += 3600_000; // midnight: nothing carries over
  assert.equal((await coins.collectCoins()).collected, 0);
  assert.equal(wallet(disk).balance, 510);
});

test("an ad pays once per request id and three times a day, and midnight opens the next three", async (t) => {
  const { coins, reopen, disk, clock } = setup(t, "2026-12-01T23:59:59.999");
  await coins.checkIn();
  const same = await Promise.all([1, 2, 3].map(() => coins.grantAdReward("ad-000001")));
  assert.deepEqual(same.map((r) => r.rewarded), [true, false, false]);
  const more = await Promise.all([2, 3, 4, 5].map((n) => coins.grantAdReward("ad-00000" + n)));
  assert.deepEqual(more.map((r) => r.rewarded), [true, true, false, false]);
  assert.equal(more[3].wallet.ad.rewardedToday, 3);
  assert.equal(wallet(disk).balance, 530);
  clock.now += 1;
  const next = reopen();
  assert.equal((await next.getWallet()).ad.rewardedToday, 0);
  assert.equal((await next.grantAdReward("ad-000001")).rewarded, false); // an old id never pays again
  assert.equal((await next.grantAdReward("ad-000006")).rewarded, true);
  assert.equal(wallet(disk).balance, 540);
});

test("an ad paid just before midnight keeps its watch-time bonus and uses none of the next day's three", async (t) => {
  const { coins, reopen, disk, clock } = setup(t, "2026-12-01T23:59:59.999");
  await coins.checkIn();
  await coins.grantAdReward("ad-000001");
  clock.now += 1;
  const next = reopen();
  const got = await next.claimAdBonus("ad-000001", 40);
  assert.deepEqual([got.bonus, got.total, got.wallet.ad.rewardedToday], [10, 20, 0]);
  await next.claimAdBonus("ad-000001", 40); // still once per ad
  for (const id of ["ad-000002", "ad-000003", "ad-000004"]) {
    assert.equal((await next.grantAdReward(id)).rewarded, true);
    assert.equal((await next.claimAdBonus(id, 40)).bonus, 10);
  }
  assert.equal((await next.grantAdReward("ad-000005")).rewarded, false);
  await assert.rejects(next.claimAdBonus("ad-000005", 40), code("AD_NOT_REWARDED")); // an unpaid ad has no bonus
  assert.equal(wallet(disk).balance, 580);
});

test("the watch-time bonus needs a paid ad, pays once per ad and follows the seconds", async (t) => {
  const { coins, disk } = setup(t);
  await coins.checkIn();
  await assert.rejects(coins.claimAdBonus("ad-000001", 40), code("AD_NOT_REWARDED"));
  const totals = [];
  for (const [id, seconds] of [["ad-000001", 30], ["ad-000002", 29], ["ad-000003", 14]]) {
    await coins.grantAdReward(id);
    const again = await Promise.all([coins.claimAdBonus(id, seconds), coins.claimAdBonus(id, seconds)]);
    totals.push(again[0].total);
  }
  assert.deepEqual(totals, [20, 15, 10]);
  assert.deepEqual(saved(disk, "coins").filter((c) => c.reason === "AD_BONUS").map((c) => c.amount), [10, 5]);
  assert.equal(wallet(disk).balance, 545);
});

test("buying: two taps charge once; too few coins, unsold and locked costumes change nothing", async (t) => {
  const { coins, reopen, disk } = setup(t);
  await coins.checkIn();
  const taps = await Promise.allSettled([coins.purchaseOutfit("outfit-03"), coins.purchaseOutfit("outfit-03")]);
  assert.deepEqual(taps.map((r) => r.status), ["fulfilled", "rejected"]);
  assert.equal(taps[1].reason.code, "OUTFIT_OWNED");
  await coins.purchaseOutfit("outfit-04");
  assert.equal(wallet(disk).balance, 100);
  const before = everything(disk);
  await assert.rejects(coins.purchaseOutfit("outfit-05"), code("COINS_NOT_ENOUGH"));
  for (const id of ["costume-lv2", "outfit-06", "outfit-10", "nope"])
    await assert.rejects(coins.purchaseOutfit(id), code("OUTFIT_NOT_FOR_SALE"));
  for (const id of ["outfit-05", "costume-lv2", "nope"]) await assert.rejects(coins.equipOutfit(id), code("OUTFIT_LOCKED"));
  assert.deepEqual(everything(disk), before);
  await assertSynced(coins, reopen);
});

test("a failed save undoes the whole operation; trying again pays or charges once", async (t) => {
  const { coins, reopen, disk, clock } = setup(t, "2026-12-01T00:00:00");
  await coins.checkIn();
  clock.now += 2 * 3600_000;
  const steps = [
    ["ack", () => coins.ackRewards([1]), 0],
    ["attend", () => coins.attend(), 5],
    ["ad", () => coins.grantAdReward("ad-000001"), 10],
    ["ad bonus", () => coins.claimAdBonus("ad-000001", 30), 10],
    ["collect", () => coins.collectCoins(), 2],
    ["purchase", () => coins.purchaseOutfit("outfit-03"), -200],
    ["equip", () => coins.equipOutfit("outfit-03"), 0],
  ];
  for (const [name, run, change] of steps) {
    const rows = everything(disk);
    const shown = await views(coins);
    const { balance } = wallet(disk);
    disk.fail = true;
    await assert.rejects(run(), code("STORAGE"), name);
    disk.fail = false;
    assert.deepEqual(everything(disk), rows, name);
    assert.deepEqual(await views(coins), shown, name);
    await run();
    assert.equal(wallet(disk).balance, balance + change, name);
    assert.notDeepEqual(everything(disk), rows, name);
    await assertSynced(coins, reopen);
  }
  // The balance is always the sum of its ledger rows.
  assert.equal(wallet(disk).balance, saved(disk, "coins").reduce((n, c) => n + c.amount, 0));
  assert.equal(wallet(disk).equippedOutfitId, "outfit-03");
});

test("루카는 200코인에 한 번 구매하고 따로 적용하면 재실행 후에도 유지된다", async (t) => {
  const { coins, reopen } = setup(t, "2026-12-01T00:00:00");
  const before = await coins.getOutfits();
  const luka = before.items.find(o => o.id === "outfit-09");
  assert.deepEqual([luka.name, luka.price, luka.owned], ["루카", 200, false]);
  await assert.rejects(coins.equipOutfit(luka.id), code("OUTFIT_LOCKED"));
  const bought = await coins.purchaseOutfit(luka.id);
  assert.equal(bought.balance, before.balance - 200);
  assert.equal(bought.equippedOutfitId, before.equippedOutfitId);
  await assert.rejects(coins.purchaseOutfit(luka.id), code("OUTFIT_OWNED"));
  await coins.equipOutfit(luka.id);
  const saved = await reopen().getOutfits();
  assert.equal(saved.equippedOutfitId, luka.id);
  assert.equal(saved.balance, bought.balance);
});
