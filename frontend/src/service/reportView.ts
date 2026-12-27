import type { Analysis } from "./types";
import { categoryChanges, type CategoryChange } from "./reportFacts";

type Totals = Pick<Analysis, "expenseTotal" | "incomeTotal" | "expenseCount" | "byCategory">;
type Snapshot = { from: string; to: string };
type Loaded<T> = { data?: T; loading: boolean; error?: unknown };

export const won = (n: number) => n.toLocaleString("ko-KR") + "원";
/** 1만원 단위로 떨어지는 금액만 줄여 쓴다. 나머지는 원 단위 그대로라 금액이 달라지지 않는다 */
export const shortWon = (n: number) =>
  n >= 10000 && n < 100000000 && n % 10000 === 0 ? `${(n / 10000).toLocaleString("ko-KR")}만원` : won(n);

/** 기간의 일수. 시작일과 끝일을 모두 센다 */
export const periodDays = (from: string, to: string) =>
  Math.round((Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / 86400000) + 1;

/** 읽기가 끝났고 요청한 기간과 정확히 같은 결과만 돌려준다. 기간을 바꾸는 중에 다른 기간이 섞이지 않게 한다 */
export function settled<T extends Snapshot>(result: Loaded<T>, from?: string, to?: string) {
  const { data, loading, error } = result;
  return !loading && !error && data && data.from === from && data.to === to ? data : undefined;
}

/** 소수점은 내린다. 0이 아닌데 0%로 보이지 않게 한다 */
export function percent(part: number, total: number) {
  const value = Math.floor((part * 100) / total);
  return part > 0 && value === 0 ? "1% 미만" : `${value.toLocaleString("ko-KR")}%`;
}

/** 두 기간의 총지출 비교. base는 "지난달 같은 기간"처럼 견줄 기간의 이름이다 */
export function compareSpending(current: number, previous: number, base: string) {
  const delta = current - previous;
  const size = Math.abs(delta);
  const amount = shortWon(size);
  if (delta === 0) {
    return { delta, rate: undefined,
      headline: current === 0 ? "두 기간 모두 기록한 지출이 없어요" : `${base}과 똑같이 썼어요` };
  }
  return {
    delta,
    // 금액 앞에서 줄을 바꿔 "썼어요"가 중간에 끊기지 않게 한다
    headline: `${base}보다\n${amount}${amount.length > 11 ? "\n" : " "}${delta > 0 ? "더" : "덜"} 썼어요`,
    // 이전 금액이 0원이면 비율을 낼 수 없다
    rate: previous > 0 ? `${percent(size, previous)} ${delta > 0 ? "증가" : "감소"}` : undefined,
  };
}

export function keyNumbers(s: Totals & Snapshot) {
  const days = periodDays(s.from, s.to);
  return {
    days,
    balance: s.incomeTotal - s.expenseTotal,
    perDay: Math.floor(s.expenseTotal / days),
    perExpense: s.expenseCount > 0 ? Math.floor(s.expenseTotal / s.expenseCount) : undefined,
  };
}

/**
 * 총지출이 움직인 방향으로 가장 크게 바뀐 분류. 총액이 같으면 가장 많이 늘고 준 분류를 함께 준다.
 * 변화 금액이 같은 분류는 한 줄에 모은다.
 */
export function changeFactors(current: Totals, previous: Totals) {
  const delta = current.expenseTotal - previous.expenseTotal;
  const changes = categoryChanges(current, previous);
  const largest = (sign: 1 | -1) => {
    const side = changes.filter((c) => c.change * sign > 0);
    const size = Math.max(0, ...side.map((c) => c.change * sign));
    return side.filter((c) => c.change * sign === size);
  };
  return [delta >= 0 ? largest(1) : [], delta <= 0 ? largest(-1) : []]
    .filter((group) => group.length > 0)
    .map((group) => ({ text: factorText(group), items: group }));
}

function factorText(group: CategoryChange[]) {
  const names = group.length > 2 ? `${group[0].name} 외 ${group.length - 1}개 분류` : group.map((c) => c.name).join("·");
  const { change } = group[0];
  return `${names} 지출이 ${group.length > 1 ? "각각 " : ""}${won(Math.abs(change))} ${change > 0 ? "늘었어요" : "줄었어요"}`;
}

const WEEKDAYS = ["월", "화", "수", "목", "금", "토", "일"];

/** 월~일 지출 합계. 짧은 기간에 없는 요일은 days가 0이다 */
export function weekdaySpending(daily: Analysis["daily"]) {
  const week = WEEKDAYS.map((label) => ({ label, amount: 0, days: 0, top: false }));
  for (const day of daily) {
    const cell = week[(new Date(day.date + "T00:00:00Z").getUTCDay() + 6) % 7];
    cell.amount += day.expense;
    cell.days++;
  }
  const max = Math.max(...week.map((d) => d.amount));
  return { max, week: week.map((d) => ({ ...d, top: max > 0 && d.amount === max })) };
}

/** 준수율은 예산을 판정할 수 있는 날(예산 이내·초과)만 분모로 쓴다 */
export function budgetRate({ kept, over }: { kept: number; over: number }) {
  const judged = kept + over;
  return judged > 0 ? { judged, rate: percent(kept, judged) } : undefined;
}
