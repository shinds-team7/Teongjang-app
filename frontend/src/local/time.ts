// Dates and instants for the on-device ledger. The service runs on Seoul time (UTC+9, no daylight saving).
// A LocalDate is "YYYY-MM-DD"; an instant is epoch milliseconds.

export type LocalDate = string;
export const ZONE_OFFSET_MS = 9 * 3600 * 1000;
const DAY_MS = 86400000;

function utc(date: LocalDate) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new RangeError("Invalid date " + date);
  const ms = Date.parse(date + "T00:00:00Z");
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== date)
    throw new RangeError("Invalid date " + date);
  return ms;
}

export function isDate(value: unknown): value is LocalDate {
  try {
    return typeof value === "string" && !!utc(value);
  } catch {
    return false;
  }
}

export function addDays(date: LocalDate, days: number): LocalDate {
  return new Date(utc(date) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Days from a to b (b - a). */
export function daysBetween(a: LocalDate, b: LocalDate) {
  return Math.round((utc(b) - utc(a)) / DAY_MS);
}

/** Calendar months like Java LocalDate.minusMonths/plusMonths (day clamped to month length). */
export function addMonths(date: LocalDate, months: number): LocalDate {
  const [y, m, d] = date.split("-").map(Number);
  const total = y * 12 + (m - 1) + months;
  const ym = yearMonth(Math.floor(total / 12), (total % 12) + 1);
  return atDay(ym, Math.min(d, lengthOfMonth(ym)));
}

/** 1 = Monday ... 7 = Sunday */
export function dayOfWeek(date: LocalDate) {
  const js = new Date(utc(date)).getUTCDay();
  return js === 0 ? 7 : js;
}

/** Monday of the week containing date. */
export function weekStart(date: LocalDate) {
  return addDays(date, 1 - dayOfWeek(date));
}

export type YearMonth = string; // "YYYY-MM"
export function yearMonth(year: number, month: number): YearMonth {
  return String(year).padStart(4, "0") + "-" + String(month).padStart(2, "0");
}
export function yearMonthOf(date: LocalDate): YearMonth {
  return date.slice(0, 7);
}
export function plusMonths(ym: YearMonth, n: number): YearMonth {
  const [y, m] = ym.split("-").map(Number);
  const total = y * 12 + (m - 1) + n;
  return yearMonth(Math.floor(total / 12), (total % 12) + 1);
}
export function lengthOfMonth(ym: YearMonth) {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}
export function atDay(ym: YearMonth, day: number): LocalDate {
  return ym + "-" + String(day).padStart(2, "0");
}

/** Seoul calendar date of an instant. */
export function dateOf(instant: number): LocalDate {
  return new Date(instant + ZONE_OFFSET_MS).toISOString().slice(0, 10);
}

/** Seoul midnight containing this instant, without formatting and parsing a date. */
export function dayStartOfInstant(instant: number) {
  return Math.floor((instant + ZONE_OFFSET_MS) / DAY_MS) * DAY_MS - ZONE_OFFSET_MS;
}

/** Seoul midnight of a date as an instant. */
export function startOf(date: LocalDate) {
  return utc(date) - ZONE_OFFSET_MS;
}

/** "2026-12-16T09:30:00.123+09:00", the form the server sent (OffsetDateTime in Seoul). */
export function formatInstant(instant: number) {
  return new Date(instant + ZONE_OFFSET_MS).toISOString().replace("Z", "+09:00");
}

/** Parses an ISO date-time with offset (or Z). Throws on anything else. */
export function parseInstant(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(value))
    throw new RangeError("Invalid date-time");
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) throw new RangeError("Invalid date-time");
  return ms;
}

export function compareDates(a: LocalDate, b: LocalDate) {
  return a < b ? -1 : a > b ? 1 : 0;
}
