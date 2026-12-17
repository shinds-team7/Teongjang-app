import { seoulDateOf, validDate } from "./occurredAt";
import type { Transaction } from "./types";
import type { ImportCandidate } from "./receiptImport/parse";
import { dupKey } from "./receiptImport/review";

function field(text: string) {
  const safe = /^[\s\u200b\ufeff]*[=+\-@'＝＋－＠]/.test(text) || /^[\t\r\n]/.test(text)
    ? "'" + text : text;
  return '"' + safe.replace(/"/g, '""') + '"';
}

export function exportLedger(items: Transaction[]) {
  return "\ufeff날짜,구분,금액,내용,분류\r\n" + items.map(t => [
    seoulDateOf(t.occurredAt), t.type === "INCOME" ? "수입" : "지출", t.amount,
    field(t.title), field(t.category?.name ?? ""),
  ].join(",")).join("\r\n");
}

/** 파일의 줄 번호(1부터)를 붙인 행. 따옴표 안 줄바꿈은 같은 행이고, 빈 줄은 건너뛴다 */
type Row = string[] & { line: number };

function readRows(input: string) {
  const rows: Row[] = [];
  let line: string[] = [], cell = "", quoted = false, closed = false;
  let lineNo = 1, startLine = 1;
  const text = input.replace(/^\ufeff/, "").replace(/\r\n?/g, "\n") + "\n";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "\n") lineNo++;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else { quoted = false; closed = true; }
    } else if (c === "," || c === "\n") {
      line.push(cell.trim());
      if (line.length > 100) throw Error("열이 너무 많아요");
      cell = "";
      closed = false;
      if (c === "\n") {
        if (line.some(Boolean)) rows.push(Object.assign(line, { line: startLine }));
        line = [];
        startLine = lineNo;
      }
    } else if (closed || (c === '"' && cell)) throw Error("따옴표를 확인해 주세요");
    else if (c === '"') quoted = true;
    else cell += c;
  }
  if (quoted) throw Error("닫히지 않은 따옴표가 있어요");
  return rows;
}

const labels = {
  date: ["날짜","거래일","일자","거래일자","거래일시","거래일자시간","거래일자및시간","거래시간","거래날짜","이용일자","이용일시"],
  title: ["내용","거래처","가맹점","가맹점명","거래내용","기재내용","보낸분받는분","보낸분/받는분","받는분/보낸분","거래상대방","통장표시내용","내통장표시","적요","거래적요","거래메모"],
  expense: ["출금","출금액","출금금액","찾으신금액","찾으신돈","지급금액","지출","지출금액","인출금액"],
  income: ["입금","입금액","입금금액","맡기신금액","맡기신돈","예입금액","수입","수입금액"],
  kind: ["구분","유형","수입/지출","입출금","입출금구분","거래구분","입금/출금","거래유형"],
  amount: ["금액","거래금액","이용금액","사용금액","거래액"],
  category: ["분류","카테고리","대분류"],
};
export type Mapping = Record<keyof typeof labels, number>;
export function inspectCsv(input: string) {
  if (input.length > 1000000 || input.includes("\ufffd")) throw Error("1MB 이하 UTF-8 CSV를 선택해 주세요");
  const all = readRows(input);
  const normalize = (s: string) => s.replace(/\s|\(원\)|\[원\]|[·:]/g,"");
  const start = Math.max(0, all.slice(0,20).findIndex(row => row.length >= 3 && row.some(c => labels.date.includes(normalize(c)))));
  const [header, ...rows] = all.slice(start);
  if (!header || header.length < 3 || !rows.length || rows.length > 500) throw Error("거래 1~500건과 열 이름이 있는 CSV를 선택해 주세요");
  const names = header.map(normalize);
  const mapping = {} as Mapping;
  for (const field of Object.keys(labels) as (keyof Mapping)[]) {
    const match = labels[field].find(label => names.includes(label));
    mapping[field] = match && names.indexOf(match) === names.lastIndexOf(match) ? names.indexOf(match) : -1;
  }
  return { header, rows, mapping };
}

function won(raw: string, empty = false) {
  const text = raw.replace(/^[₩￦]\s*|\s*원$/g, "").trim();
  if (empty && (!text || text === "-")) return 0;
  return /^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(text) ? Number(text.replace(/,/g, "")) : NaN;
}

export function importLedger(input: string, today: string, columns?: Mapping) {
  const { header, rows, mapping } = inspectCsv(input);
  const { date: d, kind: k, amount: a, title: t, category: c, income, expense } = columns ?? mapping;
  const split = income >= 0 || expense >= 0;
  const selected = [d,t,...(split ? [income,expense] : [k,a]),...(c >= 0 ? [c] : [])];
  if (selected.some(i => !Number.isInteger(i) || i < 0 || i >= header.length) || new Set(selected).size !== selected.length)
    throw Error("날짜와 내용, 입금·출금 두 열 또는 구분·금액 두 열을 각각 골라 주세요");
  const seen = new Set<string>();
  const unescape = (s: string) => s.replace(/^'(?=[\s\u200b\ufeff]*[=+\-@'＝＋－＠])/, "");
  const items: ImportCandidate[] = [];
  const skipped: { line: number; reason: string }[] = [];
  rows.forEach((row) => {
    const parts = row[d]?.match(/^(\d{4})(?:[-./]?|년\s*)(\d{1,2})(?:[-./]?|월\s*)(\d{1,2})일?(?:[ T]\d{1,2}:\d{2}(?::\d{2})?)?$/);
    const date = parts ? [parts[1],parts[2].padStart(2,"0"),parts[3].padStart(2,"0")].join("-") : "";
    const credit = won(row[income] ?? "", true), debit = won(row[expense] ?? "", true);
    const kind = row[k];
    const type = split ? credit > 0 && debit === 0 ? "INCOME" : debit > 0 && credit === 0 ? "EXPENSE" : null
      : /^(수입|입금|예입)$/.test(kind) ? "INCOME" : /^(지출|출금|지급)$/.test(kind) ? "EXPENSE" : null;
    const amount = split ? credit + debit : won(row[a] ?? "");
    const title = unescape(row[t] ?? "");
    const reason = row.length !== header.length ? "열 개수가 달라요"
      : !validDate(date) ? "날짜를 읽지 못했어요"
      : date > today ? "오늘 이후 날짜예요"
      : !type ? "입금·출금 구분을 알 수 없어요"
      : !Number.isSafeInteger(amount) || amount < 1 || amount >= 1e12 ? "금액을 읽지 못했어요"
      : !title ? "내용이 비어 있어요"
      : title.length > 40 ? "내용이 40자를 넘어요" : null;
    if (reason) {
      skipped.push({ line: row.line, reason });
      return;
    }
    const key = dupKey(date, type!, amount, title);
    const review = seen.has(key) ? ["파일에 같은 내역이 있어요"] : [];
    if (/이체|카드대금|취소|환불/.test(title)) review.push("이체·대금·취소 내역인지 확인해 주세요");
    seen.add(key);
    items.push({ date, type: type!, title, amount, categoryName: unescape(row[c] ?? ""),
      balance: null, refund: false, ownTransfer: false, review });
  });
  // 읽을 수 있는 거래가 하나도 없으면 첫 문제 줄을 알려 준다(열을 잘못 고른 경우가 대부분)
  if (!items.length) throw Error(`${skipped[0].line}번째 줄: ${skipped[0].reason}. 열을 다시 확인해 주세요`);
  return { items, skipped };
}

/** "5·9·12번째 줄" (많으면 앞 5개만) */
export function skippedLines(skipped: { line: number }[]) {
  const shown = skipped.slice(0, 5).map(s => s.line).join("·");
  return skipped.length > 5 ? `${shown}번째 줄 등 ${skipped.length}줄` : `${shown}번째 줄`;
}
