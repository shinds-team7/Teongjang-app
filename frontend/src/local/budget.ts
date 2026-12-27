// Budget rules ported from the former server (budget.BudgetCalculator, PublicHolidays, DayWeights, CharacterScore).
// Rules and examples: docs/policies.md §1·§2·§4·§5, checked against tests/policy/*.json (frontend/test/local-policy.test.cjs).
// Whole won, division rounds down.
import {
  addDays,
  addMonths,
  atDay,
  dateOf,
  dayOfWeek,
  daysBetween,
  lengthOfMonth,
  plusMonths,
  weekStart,
  yearMonthOf,
  type LocalDate,
  type YearMonth,
} from "./time";
import { Dec } from "./decimal";

/** Holidays that push a payday to the next weekday (substitute holidays included). Same list as the server had. */
const HOLIDAYS = new Set([
  "2026-12-25",
  "2027-01-01", "2027-02-06", "2027-02-07", "2027-02-08", "2027-02-09", "2027-03-01",
  "2027-05-01", "2027-05-03", "2027-05-05", "2027-05-13", "2027-06-06", "2027-07-17", "2027-07-19",
  "2027-08-15", "2027-08-16", "2027-09-14", "2027-09-15", "2027-09-16", "2027-10-03", "2027-10-04",
  "2027-10-09", "2027-10-11", "2027-12-25", "2027-12-27",
  "2028-01-01", "2028-01-26", "2028-01-27", "2028-01-28", "2028-03-01", "2028-04-12", "2028-05-01",
  "2028-05-02", "2028-05-05", "2028-06-06", "2028-07-17", "2028-08-15", "2028-10-02", "2028-10-03",
  "2028-10-04", "2028-10-05", "2028-10-09", "2028-12-25",
]);

export function isHoliday(date: LocalDate) {
  return HOLIDAYS.has(date);
}

/** Payday in a month (31 etc. become the last day). */
export function paydayIn(ym: YearMonth, payday: number): LocalDate {
  return atDay(ym, Math.min(payday, lengthOfMonth(ym)));
}

/** Actual income day in a month: weekends and holidays move to the next weekday (can cross into the next month). */
export function incomeDayIn(ym: YearMonth, payday: number): LocalDate {
  let d = paydayIn(ym, payday);
  while (dayOfWeek(d) >= 6 || HOLIDAYS.has(d)) d = addDays(d, 1);
  return d;
}

/** Nearest income day after today (today excluded). */
export function nextPayday(today: LocalDate, payday: number): LocalDate {
  const ym = yearMonthOf(today);
  for (let i = -1; i <= 1; i++) {
    const d = incomeDayIn(plusMonths(ym, i), payday);
    if (d > today) return d;
  }
  return incomeDayIn(plusMonths(ym, 2), payday);
}

/** Nearest income day on or before today (start of the current cycle). */
export function previousPayday(today: LocalDate, payday: number): LocalDate {
  const ym = yearMonthOf(today);
  for (let i = 0; i >= -2; i--) {
    const d = incomeDayIn(plusMonths(ym, i), payday);
    if (d <= today) return d;
  }
  return incomeDayIn(plusMonths(ym, -3), payday);
}

/** How many times a fixed-expense day falls in [from, toExclusive). */
export function occurrences(day: number, from: LocalDate, toExclusive: LocalDate) {
  let count = 0;
  const last = yearMonthOf(toExclusive);
  for (let ym = yearMonthOf(from); ym <= last; ym = plusMonths(ym, 1)) {
    const d = paydayIn(ym, day);
    if (d >= from && d < toExclusive) count++;
  }
  return count;
}

// ---- Day weights (§5) ----

export type Preset = "EVEN" | "RECORD" | "WEEKEND" | "WEEKDAY" | "CUSTOM";
export type DaySetting = { preset: Preset; weights: number[] };
export const WEIGHT_MIN = 5;
export const WEIGHT_MAX = 30;
export const MIN_DAYS = 7;
export const MIN_WEEKDAYS = 3;
export const RECORD_MONTHS = 3;
export const EVEN = [14, 14, 14, 14, 14, 14, 14];
export const WEEKEND = [12, 12, 12, 12, 14, 19, 19];
export const WEEKDAY = [16, 16, 16, 16, 16, 10, 10];
export const DEFAULT_DAYS: DaySetting = { preset: "EVEN", weights: EVEN };

export function fixedWeights(p: Preset): number[] | null {
  return p === "EVEN" ? EVEN : p === "WEEKEND" ? WEEKEND : p === "WEEKDAY" ? WEEKDAY : null;
}

/** 0 = Monday ... 6 = Sunday */
export function dayIndex(date: LocalDate) {
  return dayOfWeek(date) - 1;
}

export type RecordWeights = { from: LocalDate | null; to: LocalDate; days: number; weekdays: number; weights: number[] | null };

/** spent: per-date spending entered by the user (fixed-expense postings excluded). */
export function weightsFromRecords(spent: Map<LocalDate, number>, today: LocalDate): RecordWeights {
  const to = addDays(today, -1);
  const limit = addMonths(today, -RECORD_MONTHS);
  let from = null as LocalDate | null;
  const sums = [0, 0, 0, 0, 0, 0, 0];
  let days = 0;
  for (const [d, v] of spent) {
    if (d < limit || d > to || v <= 0) continue;
    days++;
    sums[dayIndex(d)] += v;
    if (from === null || d < from) from = d;
  }
  const weekdays = sums.filter((s) => s > 0).length;
  if (days < MIN_DAYS || weekdays < MIN_WEEKDAYS) return { from, to, days, weekdays, weights: null };
  const counts = [0, 0, 0, 0, 0, 0, 0];
  for (let d = from!; d <= to; d = addDays(d, 1)) counts[dayIndex(d)]++;
  return { from, to, days, weekdays, weights: share(sums, counts) };
}

/** Same algorithm and decimal precision (34 digits, half-even) as the server. */
export function share(sums: number[], counts: number[]): number[] {
  const avg = sums.map((s, k) => Dec.of(s).divide(Dec.of(counts[k])));
  const order = [0, 1, 2, 3, 4, 5, 6].sort((a, b) => avg[a].compare(avg[b]));
  const min = Dec.of(WEIGHT_MIN);
  const max = Dec.of(WEIGHT_MAX);
  for (let i = 0; i < 7; i++) {
    for (let j = 0; i + j < 7; j++) {
      const rest = Dec.of(100 - WEIGHT_MIN * i - WEIGHT_MAX * j);
      let freeSum = Dec.of(0);
      for (let n = i; n < 7 - j; n++) freeSum = freeSum.add(avg[order[n]]);
      if (rest.sign() <= 0 || freeSum.sign() === 0) continue;
      const lambda = rest.divide(freeSum);
      const s: Dec[] = new Array(7);
      let ok = true;
      for (let n = 0; n < 7 && ok; n++) {
        const k = order[n];
        const v = avg[k].multiply(lambda);
        if (n < i) {
          ok = v.compare(min) <= 0;
          s[k] = min;
        } else if (n >= 7 - j) {
          ok = v.compare(max) >= 0;
          s[k] = max;
        } else {
          ok = v.compare(min) >= 0 && v.compare(max) <= 0;
          s[k] = v;
        }
      }
      if (ok) return roundWeights(s);
    }
  }
  throw new Error("Day weights cannot be balanced");
}

function roundWeights(s: Dec[]) {
  const w: number[] = [];
  const frac: Dec[] = [];
  let total = 0;
  for (let k = 0; k < 7; k++) {
    const floor = s[k].floor();
    w.push(Number(floor.toBigInt()));
    frac.push(s[k].subtract(floor));
    total += w[k];
  }
  // Stable sort: equal fractions keep Monday first.
  const order = [0, 1, 2, 3, 4, 5, 6].sort((a, b) => frac[b].compare(frac[a]));
  for (let n = 0; total < 100; n++, total++) w[order[n]]++;
  return w;
}

/** Day budgets (Mon..Sun) from the weights of the remaining days (today .. payday-1), rounded down. */
export function splitByWeights(base: number, weights: number[], today: LocalDate, next: LocalDate) {
  let total = 0;
  for (let d = today; d < next; d = addDays(d, 1)) total += weights[dayIndex(d)];
  return weights.map((w) => Math.floor((base * w) / total));
}

// ---- Character score (§4) ----

const RATIO_START = "2026-12-27";
const LEGACY_UP = 20;
export const CHARACTER_ATTEND = 10;
const LEGACY_DOWN = 50;

/** Keep the old daily rule through Dec 26 so historical peaks survive the change. */
function budgetPoints(day: LocalDate, budget: number, expense: number) {
  if (day < RATIO_START) return expense <= budget ? LEGACY_UP : -LEGACY_DOWN;
  if (budget <= 0) return -Math.min(100, Math.floor(expense / 1000));
  return Math.max(-100, Math.trunc((budget - expense) * 100 / budget));
}
export const CHARACTER_MAX = 500;
export const CHARACTER_PER_LEVEL = 100;
export type CharacterResult = { points: number; delta: number; peak: number };

export function characterLevel(points: number) {
  return Math.floor(Math.min(points, CHARACTER_MAX) / CHARACTER_PER_LEVEL) + 1;
}

/** budgets: sorted [date, budget] pairs. The budget of a day is the last one on or before it. */
export function keptBudget(budgets: [LocalDate, number][], spent: Map<LocalDate, number>, day: LocalDate) {
  let budget: number | undefined;
  for (const [d, v] of budgets) {
    if (d > day) break;
    budget = v;
  }
  return budget !== undefined && (spent.get(day) ?? 0) <= budget;
}

export function characterScore(
  budgets: [LocalDate, number][],
  spent: Map<LocalDate, number>,
  attended: Set<LocalDate>,
  today: LocalDate,
): CharacterResult {
  if (budgets.length === 0) return { points: 0, delta: 0, peak: 0 };
  let points = 0;
  let delta = 0;
  let peak = 0;
  let index = 0;
  let budget: number | undefined;
  for (let d = budgets[0][0]; d < today; d = addDays(d, 1)) {
    while (index < budgets.length && budgets[index][0] <= d) budget = budgets[index++][1];
    const base = budgetPoints(d, budget ?? 0, spent.get(d) ?? 0);
    const before = points;
    const change = Math.min(100, base + (attended.has(d) ? CHARACTER_ATTEND : 0));
    points = Math.max(0, Math.min(CHARACTER_MAX, points + change));
    delta = points - before;
    peak = Math.max(peak, points);
  }
  return { points, delta, peak };
}

// ---- Today's spendable money (§1·§2) ----

export type Tx = { type: "EXPENSE" | "INCOME"; amount: number; occurredAt: number; fixed?: boolean };
export type Plan = { date: LocalDate; amount: number };
export type BudgetInput = {
  balance: number;
  balanceAt: number;
  payday: number;
  cardUnpaid: number;
  fixedDays: number[];
  fixedAmounts: number[];
  protectedTotal: number;
  transactions: Tx[];
  hasTransactions: boolean;
  savedSinceBalance: number;
  days: DaySetting;
  plans: Plan[];
};
export type DayPlan = { date: LocalDate; planned: number; budget: number };
export type TodayResult = {
  date: LocalDate;
  nextPayday: LocalDate;
  daysLeft: number;
  estimatedBalance: number;
  reservedFixed: number;
  cardUnpaid: number;
  protectedTotal: number;
  remaining: number;
  todaySpent: number;
  dailyBudget: number;
  todayAvailable: number;
  shortage: number;
  weekSpent: number;
  weekDaysLeft: number;
  weekAvailable: number;
  cycleStart: LocalDate;
  hasTransactions: boolean;
  dayPreset: Preset;
  dayBudgets: number[];
  reservedPlanned: number;
  dayPlans: DayPlan[];
  characterPoints: number;
  characterDelta: number;
};

export function computeToday(input: BudgetInput, today: LocalDate): TodayResult {
  const next = nextPayday(today, input.payday);
  const cycleStart = previousPayday(today, input.payday);
  const daysLeft = Math.max(1, daysBetween(today, next));
  const monday = weekStart(today);
  const sunday = addDays(monday, 6);

  let estimated = input.balance - input.savedSinceBalance;
  let todaySpent = 0;
  let weekSpent = 0;
  for (const t of input.transactions) {
    if (t.occurredAt > input.balanceAt) estimated += t.type === "INCOME" ? t.amount : -t.amount;
    if (t.type === "EXPENSE" && !t.fixed) {
      const d = dateOf(t.occurredAt);
      if (d === today) todaySpent += t.amount;
      if (d >= monday && d <= sunday) weekSpent += t.amount;
    }
  }

  // Fixed expenses up to today are posted as transactions, so only tomorrow onwards stay reserved.
  let reservedFixed = 0;
  for (let i = 0; i < input.fixedDays.length; i++)
    reservedFixed += input.fixedAmounts[i] * occurrences(input.fixedDays[i], addDays(today, 1), next);

  const planned = new Map<LocalDate, number>();
  for (const p of input.plans)
    if (p.date >= today && p.date < next) planned.set(p.date, (planned.get(p.date) ?? 0) + p.amount);
  const plannedDates = [...planned.keys()].sort();
  const todayPlanned = planned.get(today) ?? 0;
  let reservedPlanned = 0;
  for (const d of plannedDates) if (d > today) reservedPlanned += planned.get(d)!;

  const remaining = estimated - reservedFixed - reservedPlanned - input.cardUnpaid - input.protectedTotal;
  const dayBudgets = splitByWeights(Math.max(0, remaining + todaySpent - todayPlanned), input.days.weights, today, next);
  const dailyBudget = dayBudgets[dayIndex(today)] + todayPlanned;
  const todayAvailable = dailyBudget - todaySpent;
  const shortage =
    remaining < 0
      ? -remaining
      : Math.max(0, Math.max(todaySpent - dailyBudget, todayPlanned - todaySpent - remaining));
  const weekLast = sunday < next ? sunday : addDays(next, -1);
  const weekDaysLeft = Math.max(1, daysBetween(today, weekLast) + 1);
  let weekBudget = 0;
  for (let d = today; d <= weekLast; d = addDays(d, 1)) weekBudget += dayBudgets[dayIndex(d)] + (planned.get(d) ?? 0);
  const weekAvailable = Math.max(0, weekBudget - todaySpent);

  return {
    date: today,
    nextPayday: next,
    daysLeft,
    estimatedBalance: estimated,
    reservedFixed,
    cardUnpaid: input.cardUnpaid,
    protectedTotal: input.protectedTotal,
    remaining,
    todaySpent,
    dailyBudget,
    todayAvailable,
    shortage,
    weekSpent,
    weekDaysLeft,
    weekAvailable,
    cycleStart,
    hasTransactions: input.hasTransactions,
    dayPreset: input.days.preset,
    dayBudgets,
    reservedPlanned,
    dayPlans: plannedDates.map((d) => ({ date: d, planned: planned.get(d)!, budget: dayBudgets[dayIndex(d)] + planned.get(d)! })),
    characterPoints: 0,
    characterDelta: 0,
  };
}
