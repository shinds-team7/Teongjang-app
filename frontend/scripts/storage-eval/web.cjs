// How far the web storage (src/local/persist.web.ts, one localStorage entry per row) goes, in real Chromium (#513).
//   node scripts/storage-eval/web.cjs
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const { chromium } = require("@playwright/test");
const { syntheticRows } = require("./prototype.cjs");

async function main() {
  const source = fs.readFileSync(path.join(__dirname, "../../src/local/persist.web.ts"), "utf8");
  const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText;
  const browser = await chromium.launch();
  console.log("Chromium " + browser.version());
  for (const size of [1000, 5000, 10000, 20000, 30000]) {
    const page = await (await browser.newContext()).newPage();
    await page.route("http://storage.test/", (r) => r.fulfill({ contentType: "text/html", body: "<p>" }));
    await page.goto("http://storage.test/");
    const rows = await syntheticRows(size, Date.parse("2026-12-26T12:00:00+09:00"));
    const result = await page.evaluate(async ({ js, rows }) => {
      const exports = {};
      new Function("exports", js)(exports);
      const p = exports.persistence;
      const chars = rows.reduce((n, r) => n + r.col.length + r.id.length + 18 + JSON.stringify(r.value).length, 0);
      const time = async (task) => { const t = performance.now(); await task(); return Math.round((performance.now() - t) * 10) / 10; };
      await p.save([{ col: "single", id: "old", value: { kept: true } }]);
      let failed = null;
      const save = await time(() => p.save(rows).catch((e) => (failed = e.name)));
      let count = 0;
      const load = await time(async () => (count = (await p.load()).length));
      const one = failed ? null : await time(() => p.save([{ col: "transactions", id: "new", value: rows[50].value }]));
      return { rows: rows.length, millionChars: Math.round(chars / 1e4) / 100, failed, rowsAfter: count, saveAllMs: save, loadMs: load, saveOneMs: one };
    }, { js, rows });
    console.log(size, JSON.stringify(result));
    await page.close();
  }
  await browser.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
