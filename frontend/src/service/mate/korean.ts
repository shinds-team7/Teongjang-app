import { dayIndex, isHoliday } from "@/local/budget";

// Korean money and date expressions in what the user typed. The app reads amounts and dates itself and
// accepts a model's number only if it appears here, so the model can never invent an amount.
// Dates use the app's Seoul calendar dates ("YYYY-MM-DD") and weeks that start on Monday.

const DIGITS: Record<string, number> = { 일: 1, 이: 2, 삼: 3, 사: 4, 오: 5, 육: 6, 칠: 7, 팔: 8, 구: 9 };
const SMALL: Record<string, number> = { 십: 10, 백: 100, 천: 1000 };
const LARGE: Record<string, number> = { 만: 10_000, 억: 100_000_000 };
const MAX = 999_999_999_999;

type Tok = { kind: "num" | "kdigit" | "small" | "large" | "won" | "space" | "other"; text: string; value: number };

function tokenize(text: string): Tok[] {
  const out: Tok[] = [];
  const s = text.replace(/(\d),(?=\d{3}(?!\d))/g, "$1");
  let i = 0;
  while (i < s.length) {
    const rest = s.slice(i);
    const num = rest.match(/^\d+(?:\.\d+)?/);
    if (num) {
      out.push({ kind: "num", text: num[0], value: Number(num[0]) });
      i += num[0].length;
      continue;
    }
    const ch = s[i];
    if (ch in DIGITS) out.push({ kind: "kdigit", text: ch, value: DIGITS[ch] });
    else if (ch in SMALL) out.push({ kind: "small", text: ch, value: SMALL[ch] });
    else if (ch in LARGE) out.push({ kind: "large", text: ch, value: LARGE[ch] });
    else if (ch === "원") out.push({ kind: "won", text: ch, value: 0 });
    else if (/\s/.test(ch)) out.push({ kind: "space", text: ch, value: 0 });
    else out.push({ kind: "other", text: ch, value: 0 });
    i++;
  }
  return out;
}

/** Korean numeral value of number/unit tokens ("4만5천" → 45000, "만 이천" → 12000, "1.2만" → 12000). */
function value(toks: Tok[]) {
  let total = 0;
  let section = 0;
  let current = 0;
  for (const t of toks) {
    if (t.kind === "num" || t.kind === "kdigit") current = t.value;
    else if (t.kind === "small") {
      section += (current || 1) * t.value;
      current = 0;
    } else if (t.kind === "large") {
      total += (section + current || 1) * t.value;
      section = 0;
      current = 0;
    }
  }
  return Math.round(total + section + current);
}

/** Words after a bare number that make it a date, count or time, not money. */
const NOT_MONEY = /^(일|월|시|분|초|개|명|번|살|주|년|요일|시간|층|호|박|회|차|인분|병|잔|권|장|등|위|퍼센트|%|kg|km|cm)/i;

export type Money = { amount: number; text: string; index: number };

/** Every money amount in the text, in order. */
export function amounts(text: string): Money[] {
  const toks = tokenize(text);
  const out: Money[] = [];
  let i = 0;
  let pos = 0;
  const posOf: number[] = [];
  for (const t of toks) {
    posOf.push(pos);
    pos += t.text.length;
  }
  while (i < toks.length) {
    const start = toks[i];
    const numeric = start.kind === "num" || start.kind === "kdigit" || start.kind === "small" || start.kind === "large";
    if (!numeric) {
      i++;
      continue;
    }
    // The particle in "이번 한 번만 오천원" must not become a leading 10,000.
    // Inspect tokens rather than original string offsets: commas have already been removed.
    if (start.text === "만" && toks[i + 1]?.kind === "space" && toks[i + 2]?.kind !== "won"
        && /(?:번|오늘|이번|나|금액|액수|가격|비용|내역|값|지출|수입|거래|부분|합계|총액)$/.test(toks.slice(Math.max(0, i - 2), i).map(t => t.text).join(""))) {
      i++;
      continue;
    }
    // A Korean digit or unit counts only right before another unit ("삼만", "오천") or 원 ("만원").
    let j = i;
    const group: Tok[] = [];
    while (j < toks.length) {
      const t = toks[j];
      if (t.kind === "num" || t.kind === "small" || t.kind === "large") {
        group.push(t);
        j++;
      } else if (t.kind === "kdigit" && (toks[j + 1]?.kind === "small" || toks[j + 1]?.kind === "large")) {
        group.push(t);
        j++;
      } else if (t.kind === "space" && group.length && /^(num|kdigit|small|large)$/.test(toks[j + 1]?.kind ?? "") && group.some((g) => g.kind === "large")) {
        // "만 이천원": a space inside one amount only after 만/억
        j++;
      } else break;
    }
    if (!group.length) {
      i++;
      continue;
    }
    // "오천 원", "12000 원": one space before 원 still belongs to the amount.
    if (toks[j]?.kind === "space" && toks[j + 1]?.kind === "won") j++;
    const won = toks[j]?.kind === "won";
    const hasDigit = group.some((g) => g.kind === "num");
    const hasUnit = group.some((g) => g.kind === "small" || g.kind === "large");
    const onlyUnits = group.every((g) => g.kind === "small" || g.kind === "large");
    const after = toks.slice(j, j + 4).map((t) => t.text).join("");
    // A unit glued to a following letter is a word ("만나서", "천천히", "백화점"), not money.
    const wordAfter = !won && hasUnit && /^[가-힣A-Za-z]/.test(after) && !/^(원|짜리|정도|쯤|가량|넘게|이상|이하|어치)/.test(after);
    // Korean-only amounts need 원 ("삼만원", "만원"); a bare unit alone ("천", "만") is not an amount.
    const ok =
      !wordAfter &&
      !(onlyUnits && !won) &&
      (won || (hasDigit && hasUnit) || (hasDigit && !hasUnit && group[0].value >= 100 && !NOT_MONEY.test(after))) &&
      !(hasDigit && !hasUnit && !won && NOT_MONEY.test(after)) &&
      (hasDigit || won);
    const amount = value(group);
    if (ok && amount >= 1 && amount <= MAX) {
      const end = won ? j + 1 : j;
      out.push({ amount, text: toks.slice(i, end).map((t) => t.text).join(""), index: posOf[i] });
    }
    i = Math.max(j, i + 1);
  }
  return out;
}

// ---- dates ----

const WEEK = "일월화수목금토";

export function addDays(date: string, n: number) {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
const dow = (date: string) => new Date(date + "T00:00:00Z").getUTCDay();
/** Monday of the week that contains `date`. */
const monday = (date: string) => addDays(date, -((dow(date) + 6) % 7));
function ymd(y: number, m: number, d: number) {
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return dt.toISOString().slice(0, 10);
}

/**
 * The date the user meant. `past` for things that happened (records: nearest past or today),
 * `future` for plans (nearest day after today). Returns null when no date is mentioned.
 */
function fixedDay(text: string) {
  const days: [RegExp, string][] = [
    [/(크리스마스|성탄절|클스마스|X-?mas)\s*(이브|전날)/i, "12-24"],
    [/크리스마스|성탄절|클스마스|X-?mas/i, "12-25"],
    [/신정|새해(?:\s*첫날)?(?!\s*목표)/, "01-01"], [/[발밸]렌타인\s*데이/, "02-14"],
    [/화이트\s*데이/, "03-14"], [/빼빼로\s*데이/, "11-11"], [/어린이날/, "05-05"],
    [/어버이날/, "05-08"], [/광복절/, "08-15"], [/한글날/, "10-09"], [/개천절/, "10-03"],
    [/현충일/, "06-06"], [/삼일절/, "03-01"], [/연말|올해 마지막 날/, "12-31"],
  ];
  return days.find(([pattern]) => pattern.test(text))?.[1];
}

export function dateIn(text: string, today: string, mode: "past" | "future"): string | null {
  const t = text.replace(/\s+/g, " ");
  const [y, m] = today.split("-").map(Number);

  // Use the ledger's holiday table. Only count complete stretches of at least three days.
  if (mode === "future" && /(?:다음|다가오는)\s*연휴/.test(t) && !/\d+\s*월/.test(t)) {
    const off = (d: string) => dayIndex(d) >= 5 || isHoliday(d);
    for (let i = 1; i <= 366; i++) {
      const d = addDays(today, i);
      if (!off(addDays(d, -1)) && off(d) && off(addDays(d, 1)) && off(addDays(d, 2))) return d;
    }
    return null;
  }
  if (!/\d+\s*월|작년|내년|올해|\d{4}년/.test(t) && /설날|설\s*연휴|추석/.test(t)) {
    const d = /추석/.test(t) ? (/연휴/.test(t) ? "2027-09-14" : "2027-09-15") : (/연휴/.test(t) ? "2027-02-06" : "2027-02-07");
    return (mode === "future" ? today >= "2026-10-01" && today <= d : today >= d && today <= "2027-12-31") ? d : null;
  }
  const holiday = fixedDay(t);
  if (holiday && !/\d+\s*월\s*\d+\s*일/.test(t)) {
    const year = Number(t.match(/(\d{4})년/)?.[1] ?? y);
    const date = year + "-" + holiday;
    if (/\d{4}년/.test(t)) return date;
    if (/내년/.test(t)) return (y + 1) + "-" + holiday;
    if (/작년/.test(t)) return (y - 1) + "-" + holiday;
    if (/올해/.test(t)) return date;
    if (mode === "future" && date < today) return (y + 1) + "-" + holiday;
    if (mode === "past" && date > today) return (y - 1) + "-" + holiday;
    return date;
  }
  let mm = t.match(/(\d{1,2})\s*월\s*(\d{1,2})\s*일/);
  if (mm) {
    const year = t.match(/(\d{4})\s*년/);
    if (year) return ymd(+year[1], +mm[1], +mm[2]);
    let date = ymd(y, +mm[1], +mm[2]);
    if (date && mode === "future" && date < today) date = ymd(y + 1, +mm[1], +mm[2]);
    if (date && mode === "past" && date > today) date = ymd(y - 1, +mm[1], +mm[2]);
    return date;
  }
  mm = t.match(/(다음|담|이번|지난|저번)\s?달\s*(\d{1,2})\s*일/);
  if (mm) {
    const shift = mm[1] === "다음" || mm[1] === "담" ? 1 : mm[1] === "이번" ? 0 : -1;
    const base = new Date(Date.UTC(y, m - 1 + shift, 1));
    return ymd(base.getUTCFullYear(), base.getUTCMonth() + 1, +mm[2]);
  }
  mm = t.match(/(\d{1,3})\s*일\s*(전|뒤|후)/);
  if (mm) return addDays(today, (mm[2] === "전" ? -1 : 1) * +mm[1]);
  mm = t.match(/(일주일|한 ?주)\s*(전|뒤|후)/);
  if (mm) return addDays(today, mm[2] === "전" ? -7 : 7);

  const words: [RegExp, number][] = [
    [/그저께|그제/, -2],
    [/어제|어저께|간밤/, -1],
    [/오늘|방금|아까|지금|오늘밤/, 0],
    [/내일/, 1],
    [/모레/, 2],
    [/글피/, 3],
  ];
  for (const [re, n] of words) if (re.test(t)) return addDays(today, n);

  mm = t.match(/(이번|지난|저번|다음|담)?\s?주\s*([일월화수목금토])요일|(이번|지난|저번|다음|담)\s?주\s*([일월화수목금토])(?![가-힣])/) ??
    t.match(/()([일월화수목금토])요일/);
  if (mm) {
    const which = mm[1] ?? mm[3] ?? "";
    const target = WEEK.indexOf(mm[2] ?? mm[4]);
    const offset = (target + 6) % 7; // Monday = 0
    const week = which === "지난" || which === "저번" ? -7 : which === "다음" || which === "담" ? 7 : 0;
    if (which) return addDays(monday(today), week + offset);
    // No week word: nearest matching day in the direction of the mode.
    let date = addDays(monday(today), offset);
    if (mode === "past" && date > today) date = addDays(date, -7);
    if (mode === "future" && date <= today) date = addDays(date, 7);
    return date;
  }
  if (/주말/.test(t)) {
    const which = t.match(/(지난|저번|다음|담|이번)\s?주말/)?.[1] ?? "";
    let sat = addDays(monday(today), 5);
    if (which === "지난" || which === "저번") sat = addDays(sat, -7);
    else if (which === "다음" || which === "담") sat = addDays(sat, 7);
    else if (mode === "past" && sat > today) sat = addDays(sat, -7);
    else if (mode === "future" && sat < today) sat = addDays(sat, 7);
    if (mode === "future" && sat <= today) return addDays(today, 1);
    return sat;
  }
  mm = t.match(/(?:^|[^\d월])(\d{1,2})\s*일(?![요간])/);
  if (mm) {
    let date = ymd(y, m, +mm[1]);
    if (date && mode === "future" && date < today) {
      const n = new Date(Date.UTC(y, m, 1));
      date = ymd(n.getUTCFullYear(), n.getUTCMonth() + 1, +mm[1]);
    }
    if (date && mode === "past" && date > today) {
      const p = new Date(Date.UTC(y, m - 2, 1));
      date = ymd(p.getUTCFullYear(), p.getUTCMonth() + 1, +mm[1]);
    }
    return date;
  }
  return null;
}

/** Period words for questions about spending. Defaults to this month (1st ~ today). */
export function periodIn(text: string, today: string): { from: string; to: string; label: string } {
  const [y, m] = today.split("-").map(Number);
  // "지난달보다 이번 달" refers to this month, with last month as the reference.
  if (/비교|보다|대비|차이/.test(text)) {
    if (/이번\s?달/.test(text) && /(지난|저번)\s?달/.test(text)) text = "이번 달";
    else if (/이번\s?주/.test(text) && /(지난|저번)\s?주/.test(text)) text = "이번 주";
    else if (/오늘/.test(text) && /어제/.test(text)) text = "오늘";
  }
  const first = (yy: number, mm: number) => new Date(Date.UTC(yy, mm - 1, 1)).toISOString().slice(0, 10);
  if (/지난\s?달|저번\s?달|전\s?달/.test(text)) {
    const from = first(y, m - 1);
    return { from, to: addDays(first(y, m), -1), label: "지난달" };
  }
  if (/지난\s?주|저번\s?주/.test(text)) {
    const from = addDays(monday(today), -7);
    return { from, to: addDays(from, 6), label: "지난주" };
  }
  if (/이번\s?주|요번\s?주|금주/.test(text)) return { from: monday(today), to: today, label: "이번 주" };
  if (/어제/.test(text)) {
    const d = addDays(today, -1);
    return { from: d, to: d, label: "어제" };
  }
  if (/오늘/.test(text)) return { from: today, to: today, label: "오늘" };
  if (/올해|이번\s?년/.test(text)) return { from: `${y}-01-01`, to: today, label: "올해" };
  return { from: first(y, m), to: today, label: "이번 달" };
}

/** The same number of days just before `from` (last month to the same day for a month-to-date period). */
export function previousPeriod(p: { from: string; to: string }): { from: string; to: string } {
  const [y, m, d] = p.from.split("-").map(Number);
  if (d === 1) {
    const prevFirst = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 10);
    const span = (Date.parse(p.to) - Date.parse(p.from)) / 86400000;
    const prevMonthEnd = addDays(p.from, -1);
    const to = addDays(prevFirst, span) > prevMonthEnd ? prevMonthEnd : addDays(prevFirst, span);
    return { from: prevFirst, to };
  }
  const span = (Date.parse(p.to) - Date.parse(p.from)) / 86400000 + 1;
  return { from: addDays(p.from, -span), to: addDays(p.from, -1) };
}
