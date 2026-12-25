const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTs } = require("./helpers/load-ts.cjs");
const tick = () => new Promise(resolve => setImmediate(resolve));

function setup() {
  const env = { status: "DOWNLOADABLE", calls: 0, state: null };
  const nano = {
    status: async () => {
      if (env.error) throw { code: env.error };
      return env.status;
    },
    download: async emit => {
      env.calls++;
      env.emit = emit;
      return () => {};
    },
    release: async () => {},
  };
  const prep = loadTs("service/mate/preparation.ts", { "./nano": { nano } });
  env.open = () => prep.observePreparation(state => { env.state = state; });
  env.check = prep.checkPreparation;
  env.start = prep.startPreparation;
  env.latest = prep.latestPreparation;
  return env;
}

test("an existing AICore download is observed without requesting a second download", async () => {
  const e = setup();
  e.status = "DOWNLOADING";
  const close = e.open();
  await tick();
  const count = e.calls;
  e.status = "AVAILABLE";
  e.check();
  await tick();
  close();
  assert.equal(count, 0);
  assert.equal(e.state.kind, "ready");
});

test("a storage error during status polling surfaces instead of looping", async () => {
  const e = setup();
  const close = e.open();
  await tick();
  e.start();
  e.error = "DISK";
  e.check();
  await tick();
  const reason = e.state.reason;
  e.emit({ state: "failed", code: "ERROR" });
  close();
  assert.equal(reason, "disk");
});
test("reopening after a failed download rechecks whether AICore has recovered", async () => {
  const e = setup();
  const close = e.open();
  await tick();
  e.start();
  close();
  e.emit({ state: "failed", code: "ERROR" });
  e.status = "AVAILABLE";
  const leave = e.open();
  await tick();
  assert.equal(e.state.kind, "ready");
  leave();
});

test("retry details identify the failed stage and the last observed byte count", async () => {
  const e = setup();
  const close = e.open();
  await tick();
  e.start();
  e.emit({ state: "progress", bytes: 867540 });
  e.emit({ state: "failed", code: "ERROR", sdkCode: 0, message: "hidden" });
  assert.equal(e.latest(), "download · ERROR · SDK 0 · 867540B");
  assert.match(e.state.diagnostic, /download.*ERROR.*867540B/);
  close();
});
test("manual checks show a response even if the system remains DOWNLOADING", async () => {
  const e = setup();
  e.status = "DOWNLOADING";
  const close = e.open();
  await tick();
  assert.equal(e.state.source, "system");
  for (const n of [1, 2]) {
    e.check(true);
    assert.equal(e.state.kind, "checking");
    await tick();
    assert.equal(e.state.checks, n);
    assert.equal(e.state.bytes, 0);
  }
  e.status = "DOWNLOADABLE";
  e.check(true);
  await tick();
  close();
  assert.equal(e.state.kind, "download");
  assert.equal(e.calls, 0);
});

test("unknown download totals never replace a valid size, including after progress", async () => {
  const e = setup();
  const close = e.open();
  await tick();
  e.start();
  e.emit({ state: "started", total: -1 });
  const unknown = e.state.total;
  e.emit({ state: "progress", bytes: 1500000 });
  e.emit({ state: "started", total: 4000000000 });
  e.emit({ state: "started", total: -1 });
  const progress = e.state;
  e.status = "AVAILABLE";
  e.check();
  await tick();
  close();
  assert.equal(unknown, undefined);
  assert.equal(progress.total, 4000000000);
  assert.equal(progress.bytes, 1500000);
});

test("progress takes priority over stale manual status, and resets the waiting indicator", async () => {
  const e = setup();
  const close = e.open();
  await tick();
  e.start();
  e.status = "DOWNLOADING";
  e.check(true);
  await tick();
  assert.equal(e.state.checks, 1);
  e.check(true);
  e.emit({ state: "progress", bytes: 12000000 });
  await tick();
  assert.equal(e.state.checks, 0);
  assert.equal(e.state.bytes, 12000000);
  e.status = "AVAILABLE";
  e.check();
  await tick();
  close();
});
test("a fresh download immediately offers a status check with no progress event", () => {
  const r = loadTs("service/mate/readiness.ts");
  const copy = r.readinessText({kind: "downloading", source: "requested", bytes: 0});
  assert.equal(copy.action, "상태 확인");
  assert.equal(copy.title, "다운로드를 기다리고 있어요");
});

test("only internal builds show the running OTA, never the pending update", () => {
  function label(appVariant, isEmbeddedLaunch = false) {
    return loadTs("service/variant.ts", {
      "expo-constants": { __esModule: true, default: { expoConfig: { extra: { appVariant } } } },
      "expo-updates": { runtimeVersion: "3.1.0.34", isEmbeddedLaunch, updateId: "01a294da-68be-741d-b61b-d67ac99fa8f8" },
    }).AI_TEST_VERSION;
  }
  assert.equal(label("ai-internal"), "빌드 34 · OTA 01a294da");
  assert.equal(label("ai-internal", true), "빌드 34 · 기본 내장본");
  assert.equal(label(undefined), "");
});
