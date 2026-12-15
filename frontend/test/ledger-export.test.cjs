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

test("staging checks Seoul month boundaries, category references, cancellation and corruption", async () => {
  const { DatabaseSync } = require("node:sqlite");
  const source = fs.readFileSync(require.resolve("../src/service/memberStaging.ts"), "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const staging = {};
  require("node:vm").compileFunction(js, ["exports", "require"])(staging, () => api);
  const data = structuredClone(sample);
  data.dailyBudgets = [];
  data.transactions.forEach((row, index) => {
    row.categoryId = row.id;
    data.categories.push({ id: row.id, type: row.type });
    row.occurredAt = index ? "2026-12-31T15:00:00Z" : "2026-12-31T14:59:59Z";
  });
  async function check(value, current, corrupt = false) {
    const db = new DatabaseSync(":memory:");
    try {
      const result = await staging.stageMember({
        execAsync: sql => db.exec(sql),
        withTransactionAsync: task => task(),
        runAsync: (sql, ...args) => db.prepare(sql).run(...args),
        getAllAsync(sql) {
          const rows = db.prepare(sql).all();
          if (corrupt && sql.includes("SUM")) rows[0].amount++;
          return rows;
        },
      }, value, current);
      assert.deepEqual(db.prepare("SELECT month FROM staged ORDER BY id").all().map(r => r.month), ["2026-12", "2027-01"]);
      return result;
    } finally { db.close(); }
  }
  assert.deepEqual(await check(data, () => true), data.totals);
  await assert.rejects(check(data, () => true, true), /Monthly totals/);
  await assert.rejects(check({ ...data, categories: [] }, () => true), /Unknown category/);
  let steps = 0;
  await assert.rejects(check(data, () => ++steps < 4), /Session changed/);
});
