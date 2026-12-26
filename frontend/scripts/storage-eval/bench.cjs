// Times the three storage designs on synthetic data (#513). Prints Markdown tables in milliseconds.
//   node scripts/storage-eval/bench.cjs [1000,10000] [rounds]
//   SQLCIPHER_MODULE=<folder>/node_modules/better-sqlite3-multiple-ciphers adds encrypted files.
// The designs take turns within a round, and one unreported round warms up, so a busy moment does not hit one design.
// Each cell: median of the rounds' medians (lowest-highest round). Run it alone, on a computer that stays awake.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const assert = require("node:assert/strict");
const { openDb, openLedger, syntheticRows, KEY } = require("./prototype.cjs");

const NOW = Date.parse("2026-12-26T12:00:00+09:00");
const KINDS = ["memory", "indexed", "columns"];
const STEPS = ["restore", "start", "today", "month", "year", "save"];
const sizes = (process.argv[2] ?? "1000,10000").split(",").map(Number);
const rounds = Number(process.argv[3] ?? 3);
const engines = process.env.SQLCIPHER_MODULE ? ["plain", "cipher"] : ["plain"];
const plain = (v) => JSON.parse(JSON.stringify(v));
const middle = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
const ms = (n) => n.toFixed(n < 10 ? 1 : 0);
const cell = (list) => `${ms(middle(list))} (${ms(Math.min(...list))}–${ms(Math.max(...list))})`;

async function timed(times, task) {
  const all = [];
  for (let i = 0; i < times; i++) {
    const t = performance.now();
    await task(i);
    all.push(performance.now() - t);
  }
  return middle(all);
}

async function measure(dir, kind, engine, rows, expect) {
  const file = path.join(dir, "ledger.db");
  const range = (from, to) => ({ from, to, get: (k) => ({ from, to })[k] ?? null });
  const month = range("2026-12-01", "2026-12-31");
  const year = range("2026-01-01", "2026-12-31");
  const open = () => openLedger(kind, file, { engine, clock: () => NOW });
  let app = open();
  const out = { restore: await timed(1, () => app.store.replaceAll(rows)) };
  app.close();
  out.start = await timed(3, async () => {
    app = open();
    await app.run((l) => l.todayBudget());
    app.close();
  });
  app = open();
  // Every design must give the same answers before its speed means anything.
  expect(plain([await app.run((l) => l.todayBudget()), await app.run((l) => l.listTransactions(month)), await app.run((l) => l.summary(year))]));
  out.today = await timed(7, () => app.run((l) => l.todayBudget()));
  out.month = await timed(7, () => app.run((l) => l.listTransactions(month)));
  out.year = await timed(7, () => app.run((l) => l.summary(year)));
  out.save = await timed(9, (i) =>
    app.run((l) => l.createTransaction({ type: "EXPENSE", amount: 1000 + i, categoryId: 1, title: "합성 저장" }, "bench-" + i)));
  app.close();
  out.size = fs.statSync(file).size;
  fs.rmSync(file);
  return out;
}

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "storage-eval-"));
  console.log(`${os.type()} ${os.release()}, ${os.cpus()[0].model.trim()}, Node ${process.version}, SQLite ${process.versions.sqlite}, ${rounds}회\n`);
  console.log("| 거래 수 | 암호화 | 방식 | 전체 쓰기(복원) | 열기+첫 오늘 예산 | 오늘 예산 | 한 달 내역 | 1년 분석 | 거래 저장 | 파일 MB |");
  console.log("|---|---|---|---|---|---|---|---|---|---|");
  for (const size of sizes) {
    const rows = await syntheticRows(size, NOW);
    const results = new Map();
    let expected;
    for (let round = 0; round <= rounds; round++)
      for (const engine of engines)
        for (const kind of KINDS) {
          const r = await measure(dir, kind, engine, rows, (got) => (expected ? assert.deepEqual(got, expected) : (expected = got)));
          if (round > 0) results.set(engine + kind, [...(results.get(engine + kind) ?? []), r]);
        }
    for (const engine of engines)
      for (const kind of KINDS) {
        const list = results.get(engine + kind);
        console.log(`| ${size.toLocaleString()} | ${engine === "cipher" ? "예" : "아니요"} | ${kind} | ${STEPS.map((s) => cell(list.map((r) => r[s]))).join(" | ")} | ${(list[0].size / 1048576).toFixed(1)} |`);
      }
  }
  if (engines.includes("cipher")) {
    const time = async (name, key) => {
      const touch = () => { const db = openDb(path.join(dir, name), "cipher", key); db.exec("CREATE TABLE IF NOT EXISTS t (a)"); db.close(); };
      touch();
      return ms(await timed(9, touch));
    };
    console.log(`\n암호화 파일 열기: 지금 같은 문자열 키(PBKDF2) ${await time("text.db")}ms, 원시 키 ${await time("raw.db", `"x'${KEY}'"`)}ms`);
  }
  fs.rmSync(dir, { recursive: true, force: true });
}
main().catch((e) => { console.error(e); process.exit(1); });
