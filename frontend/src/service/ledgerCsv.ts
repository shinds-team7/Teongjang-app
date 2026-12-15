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

function readRows(input: string) {
  const rows: string[][] = [];
  let line: string[] = [], cell = "", quoted = false, closed = false;
  const text = input.replace(/^\ufeff/, "").replace(/\r\n?/g, "\n") + "\n";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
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
        if (line.some(Boolean)) rows.push(line);
        line = [];
      }
    } else if (closed || (c === '"' && cell)) throw Error("따옴표를 확인해 주세요");
    else if (c === '"') quoted = true;
    else cell += c;
  }
  if (quoted) throw Error("닫히지 않은 따옴표가 있어요");
  return rows;
}

export function importLedger(input: string, today: string) {
  if (input.length > 1000000 || input.includes("\ufffd")) throw Error("1MB 이하 UTF-8 CSV를 선택해 주세요");
  const [header, ...rows] = readRows(input);
  if (!header || !rows.length || rows.length > 500) throw Error("거래 1~500건을 담은 파일을 선택해 주세요");
  const column = (...names: string[]) => header.findIndex(name => names.includes(name));
  const d = column("날짜", "거래일", "일자"), k = column("구분", "유형", "수입/지출");
  const a = column("금액", "금액(원)"), t = column("내용", "거래처", "가맹점"), c = column("분류", "카테고리");
  if ([d,k,a,t].includes(-1) || new Set(header).size !== header.length)
    throw Error("날짜, 구분, 금액, 내용 열을 각각 한 번씩 넣어 주세요");
  const seen = new Set<string>();
  const unescape = (s: string) => s.replace(/^'(?=[\s\u200b\ufeff]*[=+\-@'＝＋－＠])/, "");
  return rows.map((row, i): ImportCandidate => {
    const date = row[d]?.replace(/[./]/g,"-");
    const type = row[k] === "수입" ? "INCOME" : row[k] === "지출" ? "EXPENSE" : null;
    const amount = Number(row[a]?.replace(/,/g, ""));
    const title = unescape(row[t] ?? "");
    if (row.length !== header.length || !type || !validDate(date) || date > today ||
        !/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(row[a]) || amount < 1 || amount >= 1e12 ||
        !title || title.length > 40)
      throw Error(`${i + 2}번째 줄의 날짜·구분·금액·내용을 확인해 주세요`);
    const key = dupKey(date, type, amount, title);
    const review = seen.has(key) ? ["파일에 같은 내역이 있어요"] : [];
    seen.add(key);
    return { date, type, title, amount, categoryName: unescape(row[c] ?? ""),
      balance: null, refund: false, ownTransfer: false, review };
  });
}

type DeviceRow = import("./deviceRecords.android").RecordRow;
type Draft = Omit<DeviceRow, "id">;
export function exportDeviceCsv(rows: DeviceRow[]) {
  return "\ufeff날짜,구분,금액,내용,분류,결제수단,메모\r\n" + rows.map(row => [
    row.date, row.kind === "INCOME" ? "수입" : "지출", row.amount, field(row.title),
    field(row.category ?? ""), field(row.method ?? ""), field(row.memo ?? ""),
  ].join(",")).join("\r\n");
}

const aliases = [
  ["날짜", "거래일", "일자"], ["구분", "유형", "수입/지출"], ["금액", "금액(원)"],
  ["내용", "거래처", "가맹점"], ["분류", "카테고리"], ["결제수단", "결제 수단", "수단"], ["메모", "비고"],
];
export const csvLabels = aliases.map(list => list[0]);

export function deviceCsvTable(text: string) {
  if (text.length > 1000000 || text.includes("\ufffd")) throw Error("UTF-8 파일을 확인해 주세요");
  const [header, ...rows] = readRows(text);
  if (!header || !rows.length || rows.length > 500 || new Set(header).size !== header.length)
    throw Error("중복 없는 열 제목과 거래 1~500건이 필요해요");
  return { header, rows, mapping: aliases.map(names => header.findIndex(h => names.includes(h))) };
}

export function deviceCsvPreview(table: ReturnType<typeof deviceCsvTable>, existing: DeviceRow[], today: string) {
  const { mapping, header, rows } = table;
  const used = mapping.filter(i => i !== -1);
  if (mapping.slice(0,4).includes(-1) || new Set(used).size !== used.length) return null;
  const seen = new Set(existing.map(row => dupKey(row.date, row.kind, row.amount, row.title)));
  const fresh: Draft[] = [];
  const lines = rows.map((cells, i) => {
    const [dateText, type, value, title, category, method, memo] = mapping.map(index =>
      (cells[index] ?? "").replace(/^'(?=[\s\u200b\ufeff]*[=+\-@'＝＋－＠])/, ""));
    const date = dateText.replace(/[./]/g, "-");
    const amount = Number(value.replace(/,/g, ""));
    const kind = type === "수입" ? "INCOME" : type === "지출" ? "EXPENSE" : null;
    const label = (i + 2) + "행 · " + date + " " + title.slice(0,40) + " " + value.slice(0,18);
    if (cells.length !== header.length || !kind || !validDate(date) || date > today ||
        !/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(value) || amount < 1 || amount >= 1e12 ||
        !title || title.length > 40 || category.length > 40 || memo.length > 200 ||
        !["", "미지정", "현금", "신용카드", "체크카드", "간편결제"].includes(method))
      return "오류 · " + label;
    const key = dupKey(date, kind, amount, title);
    if (seen.has(key)) return "중복 후보 · " + label;
    seen.add(key);
    fresh.push({ date, kind, amount, title, category, method: method === "미지정" ? "" : method, memo });
    return "등록 · " + label;
  });
  return { fresh, lines };
}
