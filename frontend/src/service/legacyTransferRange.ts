import type { Transaction } from "./types";
import type { RecordRow } from "./deviceRecords.android";
import { validDate, seoulDateOf } from "./occurredAt";

type ReadRange = (start: string, end: string) => Promise<{ items: Transaction[] }>;

export async function readLegacy(from: string, to: string, read: ReadRange, current: () => boolean) {
  if (!validDate(from) || !validDate(to) || from > to || from < "1900-01-01")
    throw Error("Invalid range");
  const rows: RecordRow[] = [];
  const seen = new Set<number>();
  const totals = { INCOME: 0, EXPENSE: 0 };
  let start = from;
  while (start <= to) {
    if (!current()) throw Error("Canceled");
    const boundary = start.slice(0, 4) + "-12-31";
    const end = boundary < to ? boundary : to;
    const { items } = await read(start, end);
    if (!current() || !Array.isArray(items)) throw Error("Incomplete");
    for (const tx of items) {
      const date = seoulDateOf(tx.occurredAt);
      const kind = tx.type;
      if (!date || date < start || date > end || !Number.isSafeInteger(tx.id) || tx.id <= 0 ||
          seen.has(tx.id) || !Number.isSafeInteger(tx.amount) || tx.amount <= 0 ||
          tx.amount >= 1e12 || (kind !== "INCOME" && kind !== "EXPENSE") ||
          !Number.isSafeInteger(totals[kind] + tx.amount)) throw Error("Invalid transaction");
      seen.add(tx.id);
      totals[kind] += tx.amount;
      rows.push({ id: tx.id, date, kind, amount: tx.amount, title: tx.title, occurredAt: tx.occurredAt.replace(/(\.\d{3})\d+/, "$1"),
        memo: tx.memo ?? "", category: tx.category?.name ?? "" });
    }
    if (end === to) break;
    start = String(Number(start.slice(0, 4)) + 1) + "-01-01";
  }
  return { rows, totals, from, to };
}
