// Gemini Nano wrapper and the AI 메이트 readiness states. The native module is stubbed here:
// these tests check our handling, not real Gemini Nano output (that is checked on a device).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTs } = require("./helpers/load-ts.cjs");

// Objects made inside the loaded module come from another realm; compare plain copies.
const plain = (v) => JSON.parse(JSON.stringify(v));

const r = loadTs("service/mate/readiness.ts");
const types = loadTs("service/mate/nanoTypes.ts");

function androidNano(native) {
  return loadTs("service/mate/nano.android.ts", {
    "expo-modules-core": { requireOptionalNativeModule: () => native },
  }).nano;
}

function fakeNative(overrides = {}) {
  const listeners = [];
  return {
    listeners,
    cancelled: [],
    status: async () => "AVAILABLE",
    download: async () => {},
    generate: async () => "",
    async cancel(id) { this.cancelled.push(id); },
    release: async () => {},
    addListener(event, fn) {
      const entry = { event, fn };
      listeners.push(entry);
      return { remove: () => listeners.splice(listeners.indexOf(entry), 1) };
    },
    emit(event, payload) { listeners.filter((l) => l.event === event).forEach((l) => l.fn(payload)); },
    ...overrides,
  };
}

test("a build without the native module reports MISSING, not unsupported", async () => {
  const nano = androidNano(null);
  assert.equal(nano.present, false);
  assert.equal(await nano.status(), "MISSING");
  assert.deepEqual(plain(r.fromStatus("MISSING")), { kind: "missing" });
});

test("AICore status maps to screen states; downloadable devices are not unsupported", () => {
  assert.equal(r.fromStatus("AVAILABLE").kind, "ready");
  assert.equal(r.fromStatus("DOWNLOADABLE").kind, "download");
  assert.equal(r.fromStatus("DOWNLOADING").kind, "downloading");
  assert.equal(r.fromStatus("UNAVAILABLE").kind, "unsupported");
});

test("temporary errors are retryable, not unsupported", () => {
  const err = (code, retryMs) => new types.NanoError(code, retryMs);
  assert.deepEqual(plain(r.fromError(err("QUOTA", 3600000))), { kind: "retry", reason: "quota", retryMs: 3600000 });
  assert.equal(r.fromError(err("BUSY")).reason, "busy");
  assert.equal(r.fromError(err("PREPARING")).reason, "preparing");
  assert.equal(r.fromError(err("DISK")).reason, "disk");
  assert.equal(r.fromError(err("ERROR")).reason, "error");
  assert.equal(r.fromError(err("UNSUPPORTED")).kind, "unsupported");
  assert.equal(r.readinessText({ kind: "unsupported" }).title, "이 기기에서는 AI 메이트를 지원하지 않아요");
  assert.equal(r.readinessText({ kind: "retry", reason: "disk", retryMs: 0 }).title, "저장 공간을 확보해 주세요");
  assert.equal(r.readinessText({ kind: "downloading", bytes: 1_234_000_000 }).body, "1,234MB 받음");
});

test("native rejections keep their code and retry delay", () => {
  const e = types.toNanoError({ code: "QUOTA", message: "retryMs=5000" });
  assert.equal(e.code, "QUOTA");
  assert.equal(e.retryMs, 5000);
  assert.equal(types.toNanoError(new Error("boom")).code, "ERROR");
  assert.equal(types.toNanoError({ code: "SOMETHING_NEW" }).code, "ERROR");
});

test("generate streams only its own chunks and cleans up listeners", async () => {
  const native = fakeNative({
    async generate(id) {
      this.emit("onChunk", { id: "other", text: "x" });
      this.emit("onChunk", { id, text: "안녕" });
      this.emit("onChunk", { id, text: "하세요" });
      return "안녕하세요";
    },
  });
  const nano = androidNano(native);
  const chunks = [];
  const text = await nano.generate({ system: "s", prompt: "p", onChunk: (t) => chunks.push(t) });
  assert.equal(text, "안녕하세요");
  assert.deepEqual(chunks, ["안녕", "하세요"]);
  assert.equal(native.listeners.length, 0);
});

test("aborting cancels the native request and rejects as CANCELLED", async () => {
  let reject;
  const native = fakeNative({ generate: () => new Promise((_, rj) => (reject = rj)) });
  const nano = androidNano(native);
  const controller = new AbortController();
  const pending = nano.generate({ system: "s", prompt: "p", signal: controller.signal });
  controller.abort();
  reject({ code: "CANCELLED" });
  await assert.rejects(pending, (e) => e.code === "CANCELLED");
  assert.equal(native.cancelled.length, 1);
});

test("an already aborted request never reaches the model", async () => {
  let called = false;
  const nano = androidNano(fakeNative({ generate: async () => { called = true; return ""; } }));
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(nano.generate({ system: "s", prompt: "p", signal: controller.signal }), (e) => e.code === "CANCELLED");
  assert.equal(called, false);
});

test("download forwards events and the listener can be removed", async () => {
  const native = fakeNative();
  const nano = androidNano(native);
  const events = [];
  const off = await nano.download((e) => events.push(e));
  native.emit("onDownload", { state: "progress", bytes: 10 });
  off();
  native.emit("onDownload", { state: "completed" });
  assert.deepEqual(events, [{ state: "progress", bytes: 10 }]);
});
