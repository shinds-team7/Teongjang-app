// 2.x → 3.0 automatic move: the token 2.x left on the phone is used once to copy the account to the device.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTs } = require("./helpers/load-ts.cjs");

const { Store, MemoryPersistence } = loadTs("local/store.ts");
const { createRouter } = loadTs("local/router.ts");

function setup() {
  const storage = new Map();
  const mig = loadTs("service/legacyMigration.ts", {
    "./storage": {
      readStorage: async (k) => storage.get(k) ?? null,
      writeStorage: async (k, v) => (v === null ? storage.delete(k) : storage.set(k, v)),
    },
  });
  const clock = { now: Date.parse("2026-12-20T09:00:00+09:00") };
  const store = new Store(new MemoryPersistence());
  const local = createRouter(store, () => clock.now).handle;
  return { storage, mig, clock, store, local };
}

const SERVER = {
  "/me": { id: 7, email: "a@example.com", onboarded: true, createdAt: "2026-10-01T10:00:00+09:00", provider: "kakao", hasPassword: false },
  "/budget/today": {},
  "/budget/settings": {
    balance: 800000,
    balanceAt: "2026-12-01T10:00:00+09:00",
    payday: 25,
    incomeAmount: 2000000,
    cardUnpaid: 50000,
    fixedExpenses: [{ id: 3, name: "월세", amount: 300000, day: 20 }],
    protectedItems: [{ id: 2, name: "적금", amount: 100000 }],
    seedBase: 10000,
    updatedAt: "2026-12-01T10:00:00+09:00",
  },
  "/budget/day-weights": { preset: "WEEKEND", weights: [12, 12, 12, 12, 12, 20, 20] },
  "/categories": [
    { id: 1, name: "식비", type: "EXPENSE", color: "#12B76A", icon: "restaurant", isDefault: true },
    { id: 2, name: "급여", type: "INCOME", color: "#2E90FA", icon: "cash", isDefault: true },
    { id: 30, name: "고정지출", type: "EXPENSE", color: "#98A2B3", icon: "pricetag", isDefault: false },
  ],
  transactions: [
    { id: 10, type: "EXPENSE", amount: 9000, categoryId: 1, title: "점심", memo: null, occurredAt: "2026-12-02T12:00:00+09:00", createdAt: "2026-12-02T12:00:00+09:00", fromFixed: false },
    { id: 11, type: "EXPENSE", amount: 300000, categoryId: 30, title: "월세", memo: "고정지출 자동 기록", occurredAt: "2026-12-20T00:00:00+09:00", createdAt: "2026-12-20T08:00:00+09:00", fromFixed: true },
    { id: 4, type: "EXPENSE", amount: 5000, categoryId: 1, title: "작년 커피", memo: "메모", occurredAt: "2025-03-02T12:00:00+09:00", createdAt: "2025-03-02T12:00:00+09:00", fromFixed: false },
  ],
  plans: [{ id: 5, amount: 40000, categoryId: 1, title: "약속", date: "2026-12-23", createdAt: "2026-12-10T10:00:00+09:00", updatedAt: "2026-12-10T10:00:00+09:00" }],
  "/budget/seed-money": {
    base: 10000,
    saved: 25000,
    total: 35000,
    entries: [{ cycleEnd: "2026-12-10", choice: "EXTRA", amount: 5000, createdAt: "2026-12-10T10:00:00+09:00" }],
  },
  "/coins": { balance: 320, equippedOutfitId: "outfit-03" },
  ledger: [
    { id: 9, reason: "PURCHASE", amount: -200, outfitId: "outfit-03", refDate: null, createdAt: "2026-11-01T10:00:00+09:00" },
    { id: 2, reason: "SIGNUP_GIFT", amount: 500, outfitId: null, refDate: null, createdAt: "2026-10-01T10:00:00+09:00" },
  ],
  "/outfits": {
    balance: 320,
    equippedOutfitId: "outfit-03",
    peakLevel: 2,
    items: [
      { id: "costume-lv1", owned: true },
      { id: "costume-lv2", owned: true },
      { id: "outfit-03", owned: true },
      { id: "outfit-01", owned: false },
    ],
  },
};

function server({ status = 200, failOn = null } = {}) {
  const calls = [];
  const fetcher = async (url, init) => {
    const u = new URL(url);
    const path = u.pathname.replace("/api/v1", "");
    calls.push({ path: path + u.search, auth: init.headers.Authorization });
    if (failOn && path.startsWith(failOn)) throw new Error("network");
    const reply = (body) => ({ status, json: async () => body });
    if (status !== 200) return reply({ code: "UNAUTHORIZED" });
    if (path === "/transactions") {
      const from = u.searchParams.get("from");
      const to = u.searchParams.get("to");
      return reply({ items: SERVER.transactions.filter((t) => t.occurredAt.slice(0, 10) >= from && t.occurredAt.slice(0, 10) <= to) });
    }
    if (path === "/scheduled-expenses") {
      const from = u.searchParams.get("from");
      const to = u.searchParams.get("to");
      return reply({ items: SERVER.plans.filter((p) => p.date >= from && p.date <= to) });
    }
    if (path === "/coins/ledger") return reply({ items: SERVER.ledger, nextBefore: null });
    if (path in SERVER) return reply(SERVER[path]);
    return { status: 404, json: async () => ({ code: "NOT_FOUND" }) };
  };
  return { fetcher, calls };
}

async function move(ctx, srv, empty = true) {
  return ctx.mig.moveLegacyAccount({
    ledgerIsEmpty: async () => empty,
    replace: (rows) => ctx.store.replaceAll(rows),
    now: () => ctx.clock.now,
    fetcher: srv.fetcher,
  });
}

test("the 2.x account is copied to the device once and the token is forgotten", async () => {
  const ctx = setup();
  ctx.storage.set(ctx.mig.LEGACY_TOKEN_KEY, "tok");
  const srv = server();
  assert.equal(await move(ctx, srv), "moved");
  assert.equal(ctx.storage.has(ctx.mig.LEGACY_TOKEN_KEY), false);
  assert.ok(srv.calls.every((c) => c.auth === "Bearer tok"));
  assert.equal(srv.calls[1].path, "/budget/today", "today first so the server records what came due");

  const me = await ctx.local("/me");
  assert.equal(me.onboarded, true);
  const settings = await ctx.local("/budget/settings");
  assert.equal(settings.balance, 800000);
  assert.equal(settings.balanceAt, "2026-12-01T10:00:00.000+09:00");
  assert.deepEqual(settings.fixedExpenses, [{ id: 3, name: "월세", amount: 300000, day: 20 }]);
  const old = await ctx.local("/transactions?from=2025-01-01&to=2025-12-31");
  assert.deepEqual(old.items.map((t) => [t.id, t.title, t.memo]), [[4, "작년 커피", "메모"]]);
  // Today's rent was already recorded by the server: the device must not add it again.
  const today = await ctx.local("/transactions?from=2026-12-20&to=2026-12-20");
  assert.deepEqual(today.items.map((t) => t.id), [11]);
  const plans = await ctx.local("/scheduled-expenses?from=2026-12-20&to=2026-12-31");
  assert.deepEqual(plans.items.map((p) => p.id), [5]);
  const seed = await ctx.local("/budget/seed-money");
  assert.equal(seed.total, 35000, "entries not shown by the server are kept as one correction");
  const weights = await ctx.local("/budget/day-weights");
  assert.equal(weights.preset, "WEEKEND");
  const outfits = await ctx.local("/outfits");
  assert.equal(outfits.balance, 320);
  assert.equal(outfits.peakLevel, 2);
  assert.equal(outfits.equippedOutfitId, "outfit-03");
  assert.ok(outfits.items.find((o) => o.id === "costume-lv2").owned, "unlocked level costume stays");
  // No start gift again, and no reward pop-ups for old coins.
  const ledger = await ctx.local("/coins/ledger");
  assert.deepEqual(ledger.items.map((l) => l.reason), ["PURCHASE", "SIGNUP_GIFT"]);
  const check = await ctx.local("/coins/check-in", { method: "POST" });
  assert.equal(check.wallet.balance, 320);
  // New records continue after the old ids.
  const tx = await ctx.local("/transactions", { method: "POST", key: "k1", body: { type: "EXPENSE", amount: 1000, categoryId: 1, title: "새 기록", occurredAt: "2026-12-20T09:00:00+09:00" } });
  assert.ok(tx.id > 11);
});

test("an expired token is forgotten and nothing is copied", async () => {
  const ctx = setup();
  ctx.storage.set(ctx.mig.LEGACY_TOKEN_KEY, "old");
  assert.equal(await move(ctx, server({ status: 401 })), "expired");
  assert.equal(ctx.storage.has(ctx.mig.LEGACY_TOKEN_KEY), false);
  assert.equal((await ctx.local("/me")).onboarded, false);
});

test("a network failure keeps the token for the next try and copies nothing", async () => {
  const ctx = setup();
  ctx.storage.set(ctx.mig.LEGACY_TOKEN_KEY, "tok");
  assert.equal(await move(ctx, server({ failOn: "/transactions" })), "failed");
  assert.equal(ctx.storage.get(ctx.mig.LEGACY_TOKEN_KEY), "tok");
  assert.equal((await ctx.local("/me")).onboarded, false);
});

test("records already made on this device are never overwritten", async () => {
  const ctx = setup();
  ctx.storage.set(ctx.mig.LEGACY_TOKEN_KEY, "tok");
  const srv = server();
  assert.equal(await move(ctx, srv, false), "none");
  assert.equal(srv.calls.length, 0);
  assert.equal(ctx.storage.has(ctx.mig.LEGACY_TOKEN_KEY), false);
});

test("without a 2.x token nothing happens", async () => {
  const ctx = setup();
  const srv = server();
  assert.equal(await move(ctx, srv), "none");
  assert.equal(srv.calls.length, 0);
});

test("a queued device write wins over an in-flight legacy import", async () => {
  const ctx = setup();
  ctx.storage.set(ctx.mig.LEGACY_TOKEN_KEY, "tok");
  const result = await ctx.mig.moveLegacyAccount({
    ledgerIsEmpty: async () => true,
    now: () => ctx.clock.now,
    fetcher: server().fetcher,
    replace: async rows => {
      const write = ctx.store.run(s => s.put("transactions", 99, { id: 99 }));
      const replace = ctx.store.replaceAll(rows, s => !s.all("transactions").length);
      await Promise.all([write, replace]);
    },
  });
  assert.equal(result, "failed");
  assert.equal(ctx.storage.get(ctx.mig.LEGACY_TOKEN_KEY), "tok");
  const kept = await ctx.store.snapshot();
  assert.equal(kept.length, 1);
  assert.equal(kept[0].col, "transactions");
  assert.equal(kept[0].value.id, 99);
});

test("partial responses never consume the token or replace the device ledger", async () => {
  for (const [path, status, data] of [
    ["/budget/today", 500], ["/budget/settings", 404], ["/transactions", 200, {}],
    ["/categories", 200, SERVER["/categories"].slice(0, 2)], ["/coins", 403],
    ["/coins/ledger", 200, { items: [], nextBefore: 1 }], ["/budget/seed-money", 200, {}],
  ]) {
    const ctx = setup();
    ctx.storage.set(ctx.mig.LEGACY_TOKEN_KEY, "tok");
    const srv = server();
    const result = await move(ctx, { fetcher: async (url, init) =>
      new URL(url).pathname === "/api/v1" + path ? { status, json: async () => data } : srv.fetcher(url, init) });
    assert.equal(result, "failed", path);
    assert.equal(ctx.storage.get(ctx.mig.LEGACY_TOKEN_KEY), "tok");
    assert.equal((await ctx.store.snapshot()).length, 0);
  }
});
