// AI 메이트 만 18세 이상 확인: who is asked (src/service/mate/ageGate.ts, transpiled), and that the screen
// asks before any Gemini Nano call (source check of MateScreen.tsx; the flow itself is in e2e/mate.spec.ts).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

const source = fs.readFileSync(require.resolve("../src/service/mate/ageGate.ts"), "utf8");
const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
const context = { exports: {} };
vm.runInNewContext(js, context);
const { needsAgeCheck, adultConfirmed, ADULT_KEY } = context.exports;

test("asked only where Gemini Nano can be used", () => {
  assert.equal(needsAgeCheck({ present: true, os: "android", version: 34 }), true);
  assert.equal(needsAgeCheck({ present: true, os: "android", version: 26 }), true);
  // Android 7.x: the module answers "unsupported" without ML Kit, so no extra step.
  assert.equal(needsAgeCheck({ present: true, os: "android", version: 25 }), false);
  assert.equal(needsAgeCheck({ present: true, os: "android", version: 24 }), false);
  // No module: web, iOS, builds without Gemini Nano.
  assert.equal(needsAgeCheck({ present: false, os: "android", version: 34 }), false);
  assert.equal(needsAgeCheck({ present: false, os: "ios", version: "18.0" }), false);
  assert.equal(needsAgeCheck({ present: false, os: "web", version: "" }), false);
});

test("only the exact stored answer counts; no birth date is kept", () => {
  assert.equal(adultConfirmed("yes"), true);
  for (const v of [null, undefined, "", "no", "YES", "1990-01-01"]) assert.equal(adultConfirmed(v), false);
  assert.equal(ADULT_KEY, "mate.adultConfirmed");
});

test("MateScreen prepares Gemini Nano only after the age check passes", () => {
  const screen = fs.readFileSync(require.resolve("../src/service/mate/MateScreen.tsx"), "utf8");
  const body = screen.slice(screen.indexOf("export function MateScreen()"), screen.indexOf("function errorMessage"));
  const effects = body.split("useEffect(").slice(1);
  const preparing = effects.filter((e) => e.includes("observePreparation("));
  assert.equal(preparing.length, 1);
  assert.match(preparing[0], /if \(gate !== "passed"\) return;/);
  assert.ok(body.includes('if (gate === "passed" && ready.kind === "ready") return <Room />;'));
});
