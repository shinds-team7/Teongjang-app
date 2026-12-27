import { guessCategoryName } from "./receiptImport/guessCategory";

export function quickEntry(line: string, today: string, defaultDate = today) {
  const match = line.trim().match(/^(?:(오늘|어제|내일|[일월화수목금토]요일)\s+)?(.{1,40}?)\s+(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,4}))?(만)?원?$/);
  if (!match) return;
  const [, when, rawTitle, digits, fraction, man] = match;
  const title = rawTitle.trim();
  if (/^(오늘|어제|내일|[일월화수목금토]요일)(?:\s|$)/.test(title)) return;
  if (!title || /(?:^|\s)[\d,]+원?(?:\s|$)/.test(title) || (fraction && !man)) return;
  const amount = Number(digits.replace(/,/g, "")) * (man ? 10000 : 1)
    + Number((fraction ?? "").padEnd(4, "0"));
  if (amount < 1 || amount >= 1e12) return;
  const base = new Date(today + "T00:00:00Z");
  const delta = !when || when === "오늘" ? 0 : when === "어제" ? -1 : when === "내일" ? 1
    : ("일월화수목금토".indexOf(when[0]) - base.getUTCDay() + 7) % 7;
  base.setUTCDate(base.getUTCDate() + delta);
  const date = when ? base.toISOString().slice(0, 10) : defaultDate;
  const income = guessCategoryName(title, "INCOME");
  if (/^(월급|급여|보너스|상여금?|용돈|알바비|배당금?|이자|수입)(?:$|\s)/.test(title)) {
    if (date > today) return;
    return { title, amount, date, category: income, planned: false, income: true };
  }
  const category = /^(아침|점심|저녁)( 식사)?$/.test(title) ? "식비" : guessCategoryName(title, "EXPENSE");
  return { title, amount, date, category, planned: date > today };
}
