const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTs } = require("./helpers/load-ts.cjs");
const { inspectCsv, importLedger, exportLedger } = loadTs("service/ledgerCsv.ts");
const { approvalHistory } = loadTs("service/paymentNotifications/history.ts");
const { periodInsights, merchantCategory } = loadTs("local/insights.ts");
const { Store, MemoryPersistence } = loadTs("local/store.ts");
const { quickEntry } = loadTs("service/quickEntry.ts");

const { reportRange, monthReportRange } = loadTs("service/periodReport.ts");
const plain = (value) => JSON.parse(JSON.stringify(value));

test("bank CSV maps both layouts without silently guessing a direction", () => {
  const source = '거래 내역\n거래일시,적요,출금금액(원),입금금액(원),잔액\n2026.12.01 11:30:03,커피,"3,500",,4000\n20261202,급여,-,20000,24000';
  const rows = importLedger(source, "2026-12-10").items;
  assert.equal(rows[0].type, "EXPENSE");
  assert.equal(rows[0].amount, 3500);
  assert.equal(rows[1].type, "INCOME");
  assert.equal(rows[1].date, "2026-12-02");
  // A row with both directions is skipped with its real line number (the bank title line counts), the rest still import.
  const mixed = importLedger(source.replace(",-,", ",10,"), "2026-12-10");
  assert.equal(mixed.items.length, 1);
  assert.deepEqual(plain(mixed.skipped), [{ line: 4, reason: "입금·출금 구분을 알 수 없어요" }]);
  const manual = "시점,상점,거래유형,원화\n2026/12/05,점심,출금,12000";
  const fields = { ...inspectCsv(manual).mapping, date: 0, title: 1, amount: 3 };
  assert.equal(importLedger(manual, "2026-12-10", fields).items[0].amount, 12000);
  assert.throws(() => importLedger(manual, "2026-12-10", { ...fields, title: 0 }));
});

test("CSV import keeps good rows, names bad ones by their file line, and reads ₩ amounts and Korean dates", () => {
  const { skippedLines } = loadTs("service/ledgerCsv.ts");
  const source = [
    "날짜,내용,구분,금액",
    "2026년 12월 1일,커피,지출,\"₩3,500\"",
    "",
    "2026-12-02,\"여러 줄\n메모\",지출,1000원",
    "2026-13-01,잘못된 날짜,지출,1000",
    "2026-12-03,점심,지출,abc",
    "2026-12-20,미래,지출,1000",
    "2026-12-04,,지출,1000",
    "2026-12-05,빠진 열,지출",
    "2026.12.06,버스,출금,\" 1,250 원\"",
  ].join("\n");
  const { items, skipped } = importLedger(source, "2026-12-10");
  assert.deepEqual(JSON.parse(JSON.stringify(items.map((r) => [r.date, r.title, r.amount]))), [
    ["2026-12-01", "커피", 3500], ["2026-12-02", "여러 줄\n메모", 1000], ["2026-12-06", "버스", 1250]]);
  assert.deepEqual(JSON.parse(JSON.stringify(skipped)), [
    { line: 6, reason: "날짜를 읽지 못했어요" },
    { line: 7, reason: "금액을 읽지 못했어요" },
    { line: 8, reason: "오늘 이후 날짜예요" },
    { line: 9, reason: "내용이 비어 있어요" },
    { line: 10, reason: "열 개수가 달라요" },
  ]);
  assert.equal(skippedLines(skipped), "6·7·8·9·10번째 줄");
  assert.equal(skippedLines([...skipped, { line: 12 }]), "6·7·8·9·10번째 줄 등 6줄");
  // Nothing readable: the first bad line is named.
  assert.throws(() => importLedger("날짜,내용,구분,금액\n2026-12-01,커피,지출,abc", "2026-12-10"), /2번째 줄: 금액을 읽지 못했어요/);
  // The same file twice in one import is flagged for review, not silently doubled.
  const twice = importLedger("날짜,내용,구분,금액\n2026-12-01,커피,지출,3500\n2026-12-01,커피,지출,3500", "2026-12-10").items;
  assert.deepEqual(plain(twice.map((r) => r.review.length)), [0, 1]);
});

test("ledger CSV round-trips quoted Korean, formulas, and flags duplicate rows", () => {
  const tx = { title: '=SUM(1,2)"한글"', category: {name: "기타"}, type: "EXPENSE",
    occurredAt: "2026-12-14T16:00:00Z", amount: 9800 };
  const csv = exportLedger([tx,tx]);
  assert.ok(csv.includes("\u0027=SUM"));
  const rows = importLedger(csv, "2026-12-15").items;
  assert.equal(rows[0].date, "2026-12-15");
  assert.equal(rows[0].title, tx.title);
  assert.equal(rows[0].categoryName, "기타");
  assert.equal(rows[1].review.length, 1);
  assert.throws(() => importLedger(csv, "2026-12-14"));
  // One bad amount skips only that row (line 2), the other still imports.
  const partial = importLedger(csv.replace("9800","-5"), "2026-12-15");
  assert.equal(partial.items.length, 1);
  assert.equal(partial.skipped[0].line, 2);
  assert.throws(() => importLedger(csv.replaceAll("9800","-5"), "2026-12-15"));
  assert.throws(() => importLedger(csv.slice(0,-1), "2026-12-15"));
});

test("approval history retains only transaction fields and rejects sensitive, duplicate and reversed texts", () => {
  const body = "[Web발신]\n삼성카드승인\n12/15 12:30\n승인금액: 5,000원\n가맹점: 가상카페";
  const item = { body, postedAt: Date.parse("2026-12-15T12:31:00+09:00"), id: "a".repeat(64) };
  const rows = approvalHistory([item, item, { ...item, id:"b".repeat(64), body: body + " 취소" },
    { ...item, id:"c".repeat(64), body: body + " 인증번호" }]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].title, "가상카페");
  assert.equal(rows[0].approvedAt, "2026-12-15T12:30:00+09:00");
  assert.ok(!JSON.stringify(rows).includes("Web발신"));
});

test("one-line entry separates expenses and plans, including month boundaries", () => {
  const parse = text => plain(quickEntry(text, "2027-01-01"));
  assert.deepEqual(parse("어제 택시 8500"), {
    date: "2026-12-31", title: "택시", amount: 8500, category: "교통", planned: false,
  });
  assert.equal(parse("점심 12,000원").category, "식비");
  assert.equal(parse("편의점 1.2만").amount, 12000);
  assert.equal(parse("토요일 약속 3만원").date, "2027-01-02");
  assert.equal(parse("내일 점심 15000").planned, true);
  for (const bad of ["점심 0","택시 1,00","카페 2.3원","커피 5000 3000","점심 1000000000000"]) {
    assert.equal(quickEntry(bad, "2027-01-01"), undefined);
  }
});

test("salary is income, future income is never converted to a scheduled expense", () => {
  assert.equal(quickEntry("월급 250만원", "2026-12-16").income, true);
  assert.equal(quickEntry("월급 250만원", "2026-12-16").amount, 2500000);
  assert.equal(quickEntry("내일 월급 250만원", "2026-12-16"), undefined);
  assert.equal(quickEntry("월급날 점심 10000", "2026-12-16").income, undefined);
});

test("report comparison uses equal days over leap years and year boundaries", () => {
  assert.deepEqual(plain(reportRange("2024-03-01","2024-03-03")), {
    start:"2024-03-01", end:"2024-03-03", previousStart:"2024-02-27", previousEnd:"2024-02-29"
  });
  assert.equal(reportRange("2027-01-01","2027-01-01").previousStart, "2026-12-31");
  assert.equal(reportRange("2027-01-02","2027-01-01"), undefined);
});

test("monthly report compares with the same days of last month, clamped to its last day", () => {
  assert.deepEqual(plain(monthReportRange("2026-12-16")), {
    start:"2026-12-01", end:"2026-12-16", previousStart:"2026-11-01", previousEnd:"2026-11-16"
  });
  assert.equal(monthReportRange("2027-03-31").previousEnd, "2027-02-28");
  assert.equal(monthReportRange("2024-03-30").previousEnd, "2024-02-29");
  assert.equal(monthReportRange("2027-01-05").previousStart, "2026-12-01");
});

test("monthly report distinguishes missing days, excludes adjustments and remembers a corrected merchant", async () => {
  const store = new Store(new MemoryPersistence());
  const at = d => Date.parse("2026-12-0" + d + "T10:00:00+09:00");
  await store.run(s => {
    s.put("dailyBudgets", "2026-12-01", { date: "2026-12-01", dailyBudget: 10000 });
    for (const d of [1,2]) s.put("transactions", d, { title:"가상 카페", type:"EXPENSE", categoryId:d,
      amount:d * 7000, occurredAt:at(d), updatedAt:at(d) });
    s.put("seedAdditions", 1, { amount:5000, createdAt:at(1), adjustment:false });
    s.put("seedAdditions", 2, { amount:100000, createdAt:at(2), adjustment:true });
    const view = periodInsights(s, "2026-12-01", "2026-12-03");
    assert.equal(view.kept, 1);
    assert.equal(view.over, 1);
    assert.equal(view.missing, 1);
    assert.equal(view.savings, 5000);
    assert.equal(view.top, "수요일");
    assert.equal(merchantCategory(s, "가상카페"), 2);
    assert.equal(merchantCategory(s, "가상카페 본점"), undefined);
  });
});

const backupStubs = {
  "expo-crypto": { getRandomBytesAsync: async n => new Uint8Array(n).fill(0xab) },
  "@/local": { exportRows: async () => [] },
  "@/local/backup": { sealBackup: async () => new Uint8Array([1]), checkPassword: () => true },
  "./backupTools": { backupTools: async () => ({}) },
  "./backupNative": { backupNative: null },
};

test("automatic backup is opt-in, verifies bytes, respects seven days and forgets settings", async () => {
  const kv = new Map();
  let writes = 0;
  const mod = loadTs("service/backupSchedule.ts", {
    "react-native": { Platform:{ OS:"android" } },
    "expo-notifications": { cancelScheduledNotificationAsync: async () => {} },
    "expo-file-system": { Directory: class {
      static async pickDirectoryAsync() { return { uri:"test-folder" }; }
      createFile() { return { write() { writes++; }, bytes: async () => new Uint8Array([1]), delete() {} }; }
    } },
    ...backupStubs,
    "./localNotifications": {}, "./storage": {
      readStorage: async k => kv.get(k), writeStorage: async (k,v) => v === null ? kv.delete(k) : kv.set(k,v),
    },
  });
  await mod.runBackupIfDue();
  assert.equal(writes, 0);
  await mod.enableAutomatic();
  await mod.runBackupIfDue();
  assert.equal(writes, 1);
  const key = "flexable.autoBackup";
  kv.set(key, JSON.stringify({ ...JSON.parse(kv.get(key)), time:0 }));
  await Promise.all([mod.runBackupIfDue(), mod.runBackupIfDue()]);
  assert.equal(writes, 2);
  await mod.clearBackupSchedule();
  assert.ok(!kv.has(key));
});

test("automatic backup keeps only this device's newest three automatic files and never touches other files", async () => {
  const kv = new Map();
  const deleted = [];
  // Tag "abababab" comes from the stubbed random bytes. Other devices' files, 3.0 files without a tag and
  // manual backups stay, even in a folder shared with another phone.
  const names = ["teongjang-auto-abababab-100.tjl", "teongjang-auto-abababab-400.tjl", "teongjang-auto-abababab-200.tjl",
    "teongjang-auto-abababab-300.tjl", "teongjang-auto-cdcdcdcd-50.tjl", "teongjang-auto-100.tjl",
    "teongjang-backup-2026-12-01.tjl", "teongjang-backup-2026-12-01-before-restore.tjl", "notes.txt"];
  const file = name => ({ name, delete() { deleted.push(name); } });
  const mod = loadTs("service/backupSchedule.ts", {
    "react-native": { Platform:{ OS:"android" } },
    "expo-notifications": { cancelScheduledNotificationAsync: async () => {} },
    "expo-file-system": { Directory: class {
      static async pickDirectoryAsync() { return { uri:"test-folder" }; }
      createFile(name) { names.push(name); return { uri: name, write() {}, bytes: async () => new Uint8Array([1]) }; }
      list() { return names.map(file); }
    } },
    ...backupStubs,
    "./localNotifications": {}, "./storage": {
      readStorage: async k => kv.get(k), writeStorage: async (k,v) => v === null ? kv.delete(k) : kv.set(k,v),
    },
  });
  assert.equal(mod.KEEP_AUTO, 3);
  assert.equal(await mod.enableAutomatic(), true);
  assert.match(names.at(-1), /^teongjang-auto-abababab-\d+\.tjl$/);
  assert.deepEqual(deleted.sort(), ["teongjang-auto-abababab-100.tjl", "teongjang-auto-abababab-200.tjl"]);
});

test("the backup file password: off by default, a 3.0 automatic backup password counts as on and survives turning automatic backup off", async () => {
  const kv = new Map();
  const sealed = [];
  const mod = loadTs("service/backupSchedule.ts", {
    "react-native": { Platform:{ OS:"android" } },
    "expo-notifications": { cancelScheduledNotificationAsync: async () => {} },
    "expo-file-system": { Directory: class {
      static async pickDirectoryAsync() { return { uri:"test-folder" }; }
      createFile(name) { return { uri: name, write() {}, bytes: async () => new Uint8Array([1]) }; }
      list() { return []; }
    } },
    ...backupStubs,
    "@/local/backup": { sealBackup: async (_rows, password) => { sealed.push(password); return new Uint8Array([1]); }, checkPassword: p => p.trim().length >= 10 },
    "./localNotifications": {}, "./storage": {
      readStorage: async k => kv.get(k), writeStorage: async (k,v) => v === null ? kv.delete(k) : kv.set(k,v),
    },
  });
  assert.equal(await mod.backupPassword(), null);
  await mod.enableAutomatic();
  assert.deepEqual(sealed, [null]);                      // no password: TJP1
  // A 3.0 user: automatic backup with a password, no separate setting yet.
  kv.set("flexable.autoBackup", JSON.stringify({ uri: "test-folder", password: "old password 1234", time: 0 }));
  assert.equal(await mod.backupPassword(), "old password 1234");
  await mod.runBackupIfDue();
  assert.equal(sealed.at(-1), "old password 1234");    // still encrypted without asking
  await mod.disableAutomatic();
  assert.equal(await mod.backupPassword(), "old password 1234");
  // Turning the password off is the person's own choice and applies to automatic backup too.
  await mod.enableAutomatic();
  await mod.setBackupPassword(null);
  assert.equal(await mod.backupPassword(), null);
  assert.equal(JSON.parse(kv.get("flexable.autoBackup")).password, "");
  await assert.rejects(mod.setBackupPassword("short"));
  await mod.clearBackupSchedule();
  assert.ok(!kv.has("flexable.backupPassword") && !kv.has("flexable.autoBackup"));
});

test("cancelling the folder picker is not an error and changes nothing", async () => {
  const kv = new Map();
  const mod = loadTs("service/backupSchedule.ts", {
    "react-native": { Platform:{ OS:"android" } },
    "expo-notifications": { cancelScheduledNotificationAsync: async () => {} },
    "expo-file-system": { Directory: class {
      static async pickDirectoryAsync() { throw Object.assign(new Error("The file picker was cancelled by the user"), { code: "ERR_PICKER_CANCELLED" }); }
    } },
    ...backupStubs,
    "./localNotifications": {}, "./storage": {
      readStorage: async k => kv.get(k), writeStorage: async (k,v) => v === null ? kv.delete(k) : kv.set(k,v),
    },
  });
  assert.equal(await mod.enableAutomatic(), false);
  assert.equal((await mod.backupDetails()).status, "off");
  assert.equal(mod.folderLabel("content://com.android.externalstorage.documents/tree/primary%3ADocuments%2F%ED%85%85%EC%9E%A5"), "Documents/텅장");
  assert.equal(mod.folderLabel("content://com.android.externalstorage.documents/tree/primary%3A"), "내장 저장공간");
});

test("a failed automatic backup keeps retrying every six hours and records when the folder is gone", async () => {
  const kv = new Map();
  let fail = false, missing = false, writes = 0, notices = 0;
  const mod = loadTs("service/backupSchedule.ts", {
    "react-native": { Platform:{ OS:"android" } },
    "expo-notifications": { cancelScheduledNotificationAsync: async () => {}, scheduleNotificationAsync: async () => { notices++; } },
    "expo-file-system": { Directory: class {
      static async pickDirectoryAsync() { return { uri:"other-folder" }; }
      get exists() { return !missing; }
      createFile() { if (fail) throw new Error("denied"); return { write() { writes++; }, bytes: async () => new Uint8Array([1]), delete() {} }; }
    } },
    ...backupStubs,
    "./localNotifications": { notificationsAllowed: async () => true, ensureChannel: async () => {} },
    "./storage": { readStorage: async k => kv.get(k), writeStorage: async (k,v) => v === null ? kv.delete(k) : kv.set(k,v) },
  });
  const key = "flexable.autoBackup";
  const patch = v => kv.set(key, JSON.stringify({ ...JSON.parse(kv.get(key)), ...v }));
  kv.set("flexable.backupPassword", "test password");
  await mod.enableAutomatic();
  const firstSuccess = (await mod.backupDetails()).lastSuccess;
  assert.ok(firstSuccess > 0);
  fail = true; missing = true;
  patch({ time:0 });
  await mod.runBackupIfDue();
  let d = await mod.backupDetails();
  assert.equal(d.status, "failed");
  assert.equal(d.failures, 1);
  assert.equal(d.folderMissing, true);
  assert.equal(notices, 1);
  await mod.runBackupIfDue();                 // within six hours: no new attempt
  assert.equal((await mod.backupDetails()).failures, 1);
  patch({ failedAt: Date.now() - 6 * 3600000 });
  await mod.runBackupIfDue();                 // retried, still failing, no second notice
  assert.equal((await mod.backupDetails()).failures, 2);
  assert.equal(notices, 1);
  fail = false; missing = false;
  await mod.changeAutomaticFolder();
  d = await mod.backupDetails();
  assert.equal(d.status, "on");
  assert.equal(d.failures, 0);
  assert.equal(JSON.parse(kv.get(key)).uri, "other-folder");
  assert.equal(JSON.parse(kv.get(key)).password, "test password");
  kv.set(key, JSON.stringify({ uri:"old", password:"p", time:0, failed:true }));   // settings saved by the previous version
  assert.equal(await mod.backupStatus(), "failed");
  await mod.runBackupIfDue();                 // old "failed" without failedAt is retried right away
  assert.equal(await mod.backupStatus(), "on");
});

test("card app and text on either side of midnight are reviewed, not auto-saved", async () => {
  const { importPaymentNotices } = loadTs("service/paymentNotifications/process.ts");
  const notice = { id:"a".repeat(64), packageName:"kr.co.samsungcard.mpocket", title:"",
    postedAt:Date.parse("2026-12-16T00:01:00+09:00"), prepared:"",
    body:"삼성카드승인\n12/16 00:01\n5,000원\n가상카페" };
  const result = await importPaymentNotices([notice], {
    current: () => true, category: async () => 1, rejected: new Map(),
    existing: async day => day === "2026-12-15" ? [{ type:"EXPENSE", title:"가상카페 지점", amount:5000,
      occurredAt:"2026-12-15T23:59:00+09:00", memo:"결제 문자에서 가져옴" }] : [],
    prepare: () => assert.fail("duplicate"), save: () => assert.fail("duplicate"),
  });
  assert.equal(result.saved, 0);
  assert.ok(result.problems[0].duplicate);
});

test("native optional payment sources and review-only list stay in sync", () => {
  const { WALLETS } = loadTs("service/paymentNotifications/sources.ts");
  const kotlin = require("node:fs").readFileSync(require("node:path").join(__dirname,
    "../modules/payment-notifications/android/src/main/java/expo/modules/paymentnotifications/PaymentStore.kt"), "utf8");
  const names = [...kotlin.match(/val wallets = setOf\(([^)]+)\)/)[1].matchAll(/"([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(names.sort(), Object.keys(WALLETS).sort());
});

test("restoring a backup turns automatic backup off but keeps the backup file password; wiping forgets it", async () => {
  const kv = new Map();
  const mod = loadTs("service/backupSchedule.ts", {
    "react-native": { Platform:{ OS:"android" } },
    "expo-notifications": { cancelScheduledNotificationAsync: async () => {} },
    "expo-file-system": { Directory: class {} },
    ...backupStubs,
    "./localNotifications": {}, "./storage": {
      readStorage: async k => kv.get(k), writeStorage: async (k,v) => v === null ? kv.delete(k) : kv.set(k,v),
    },
  });
  kv.set("flexable.autoBackup", JSON.stringify({ uri: "f", password: "old password 1234", time: 1 }));
  await mod.clearBackupSchedule(false);
  assert.equal((await mod.backupDetails()).status, "off");
  assert.equal(await mod.backupPassword(), "old password 1234");
  await mod.clearBackupSchedule();
  assert.equal(await mod.backupPassword(), null);
});
