const { test } = require("node:test");
const assert = require("node:assert/strict");
const ts = require("typescript");
const fs = require("node:fs");
const source = fs.readFileSync(require.resolve("../src/service/deviceBackup.ts"), "utf8");
const js = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText;
const api = {};
require("node:vm").compileFunction(js, ["exports", "require"])(api, require);

test("portable backup authenticates bytes, excludes non-record fields and rejects other versions", async () => {
  const random = async n => require("node:crypto").randomBytes(n);
  const row = { id: 1, title: "버스", memo: "환승", occurredAt: "2026-12-10T11:45:00+09:00", method: "체크카드", category: "교통", amount: 1500, date: "2026-12-10", kind: "EXPENSE" };
  const password = "correct test only";
  const bytes = await api.seal([{ ...row, token: "excluded" }], password, random);
  assert.deepEqual(await api.unseal(bytes, password), [row]);
  await assert.rejects(api.unseal(bytes, "incorrect password"));
  const changed = bytes.slice();
  changed[changed.length - 1] ^= 1;
  await assert.rejects(api.unseal(changed, password));
  bytes[3]++;
  await assert.rejects(api.unseal(bytes, password));
  await assert.rejects(api.seal([row, row], password, random));
  await assert.rejects(api.seal([{ ...row, date: "2026-02-30" }], password, random));
});
