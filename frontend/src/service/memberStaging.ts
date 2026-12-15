import type { SQLiteDatabase } from "expo-sqlite";
import { type MemberSnapshot, verifyMemberTotals } from "./ledgerExport";

type Check = { month: string; kind: string; amount: number; count: number };

// Only use an isolated in-memory database. The caller closes it even on cancellation.
export async function stageMember(db: SQLiteDatabase, data: MemberSnapshot, current: () => boolean) {
  verifyMemberTotals(data);
  const check = () => { if (!current()) throw Error("Session changed"); };
  check();
  const groups = new Map(data.categories.map(c => [c.id, c.type]));
  const expected = new Map<string, Check>();
  for (const p of data.plans) {
    if (groups.get(p.categoryId) !== "EXPENSE" || !Number.isSafeInteger(p.amount) || p.amount <= 0)
      throw Error("Invalid plan");
  }
  const dates = data.dailyBudgets.map(d => d.date);
  if (new Set(dates).size !== dates.length) throw Error("Duplicate day");
  await db.execAsync("PRAGMA temp_store=MEMORY; CREATE TABLE staged (id INTEGER PRIMARY KEY, month TEXT, kind TEXT, amount INTEGER, payload TEXT); CREATE TABLE sections (name TEXT PRIMARY KEY, payload TEXT);");
  await db.withTransactionAsync(async () => {
    for (const [name, value] of Object.entries(data)) {
      if (name === "transactions") continue;
      check();
      await db.runAsync("INSERT INTO sections VALUES (?,?)", name, JSON.stringify(value));
    }
    for (const row of data.transactions) {
      check();
      if (groups.get(row.categoryId) !== row.type) throw Error("Unknown category");
      const month = new Date(Date.parse(row.occurredAt) + 32400000).toISOString().slice(0, 7);
      const key = month + row.type;
      const total = expected.get(key) ?? { month, kind: row.type, amount: 0, count: 0 };
      total.amount += row.amount;
      total.count++;
      expected.set(key, total);
      await db.runAsync("INSERT INTO staged VALUES (?,?,?,?,?)", row.id, month, row.type, row.amount, JSON.stringify(row));
    }
    const actual = await db.getAllAsync<Check>("SELECT month,kind,SUM(amount) amount,COUNT(*) count FROM staged GROUP BY month,kind");
    if (actual.length !== expected.size || actual.some(r => {
      const e = expected.get(r.month + r.kind);
      return e?.amount !== r.amount || e.count !== r.count;
    })) throw Error("Monthly totals mismatch");
    const sections = await db.getAllAsync<{name: keyof MemberSnapshot; payload: string}>("SELECT * FROM sections");
    if (sections.length !== Object.keys(data).length - 1 ||
        sections.some(s => JSON.stringify(data[s.name]) !== s.payload)) throw Error("Section mismatch");
    const stored = await db.getAllAsync<{id: number; payload: string}>("SELECT id,payload FROM staged");
    const source = new Map(data.transactions.map(row => [row.id, row]));
    if (stored.length !== source.size || stored.some(r => r.payload !== JSON.stringify(source.get(r.id))))
      throw Error("Transaction mismatch");
    check();
  });
  check();
  return data.totals;
}
