// Runs the real src/utils/format.ts (transpiled): 달력 칸 금액 줄임 규칙.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

const source = fs.readFileSync(require.resolve("../src/utils/format.ts"), "utf8");
const js = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText;
const context = { exports: {} };
vm.runInNewContext(js, context);
const { calendarAmount } = context.exports;

test("calendar amounts keep full numbers under 1,000,000 and shorten to 만 above, without 원", () => {
  const cases = [
    [5500, "5,500"],
    [12000, "12,000"],
    [120000, "120,000"],
    [999999, "999,999"],
    [1000000, "100만"],
    [1234567, "123.4만"],
    [1239999, "123.9만"],
    [2500000, "250만"],
    [10000000, "1,000만"],
    [123456789, "12,345.6만"],
  ];
  for (const [n, text] of cases) assert.equal(calendarAmount(n), text, String(n));
});
