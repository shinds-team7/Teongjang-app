const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
const source = fs.readFileSync(require.resolve("../src/service/ledgerExport.ts"), "utf8");
const api = {};
require("node:vm").runInNewContext(ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText, { exports: api });

const sample = {
  version: 1, asOf: "2026-12-15T00:00:00Z", settings: { seedBase: 100 },
  transactions: [{ id: 1, amount: 9, type: "EXPENSE" }, { id: 2, amount: 30, type: "INCOME" }],
  savings: [{ amount: -20 }], plans: [], categories: [], rewards: [], postings: [],
  wallet: { balance: 0, equippedOutfitId: "hat" },
  outfits: { balance: 0, equippedOutfitId: "hat", items: [{ id: "hat", owned: true }] },
  totals: { transactionCount: 2, income: 30, expense: 9, planCount: 0, savingsCount: 1,
    savingsTotal: 80, rewardCount: 0, ownedOutfitCount: 1 },
};
test("member export includes base savings and corrections", () => api.verifyMemberTotals(sample));
test("member export rejects every mismatch, duplicate, unsafe amount and incompatible version", () => {
  for (const key of Object.keys(sample.totals)) {
    const copy = structuredClone(sample);
    copy.totals[key]++;
    assert.throws(() => api.verifyMemberTotals(copy));
  }
  for (const change of [
    x => x.version++, x => x.transactions[1].id = 1, x => x.wallet.balance++,
    x => x.transactions[0].amount = x.totals.expense = 2 ** 53,
    x => x.postings = [{ postingKey: "a" }, { postingKey: "a" }],
  ]) {
    const copy = structuredClone(sample);
    change(copy);
    assert.throws(() => api.verifyMemberTotals(copy));
  }
});
