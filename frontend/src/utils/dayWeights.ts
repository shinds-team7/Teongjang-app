// 요일별 비중 화면 문구와 드래그 값 변환(docs/policies.md §5). 금액은 서버(GET /budget/today의 dayBudgets)가 준다.
// 타입은 test/day-weights.test.cjs가 그대로 읽을 수 있게 이 파일 안에 적는다.

export type Preset = "EVEN" | "RECORD" | "WEEKEND" | "WEEKDAY" | "CUSTOM";

export const DAYS = ["월", "화", "수", "목", "금", "토", "일"];

export const PRESET_LABEL: Record<Preset, string> = {
  EVEN: "기본 배분",
  RECORD: "내 기록 기준",
  WEEKEND: "주말 넉넉히",
  WEEKDAY: "평일 넉넉히",
  CUSTOM: "직접 조정",
};

export const PRESET_DETAIL: Record<Exclude<Preset, "CUSTOM">, string> = {
  EVEN: "매일 같은 금액을 쓰도록 배분해요",
  RECORD: "최근 3개월간 기록한 지출을 기반으로 배분해요",
  WEEKEND: "금요일과 주말에 더 쓰도록 배분해요",
  WEEKDAY: "평일에 더 쓰도록 배분해요",
};

type RecordInfo = {
  from?: string | null;
  to: string;
  days: number;
  weekdays: number;
  minDays: number;
  minWeekdays: number;
};

export function recordHint(r: RecordInfo, available: boolean) {
  if (available) return PRESET_DETAIL.RECORD;
  if (r.days < r.minDays)
    return `지출을 기록한 날이 ${r.minDays - r.days}일 더 있으면 쓸 수 있어요`;
  return `${r.minWeekdays}개 요일 이상 기록이 있으면 쓸 수 있어요`;
}

/** 막대 안에서 손가락 위치(위에서 y, 막대 높이 height) → 비중. 맨 위가 max, 맨 아래가 min */
export function weightAt(y: number, height: number, min: number, max: number) {
  if (!(height > 0)) return min;
  const ratio = 1 - Math.min(1, Math.max(0, y / height));
  return Math.round(min + ratio * (max - min));
}

/** 막대 채움 비율(0~1). min이어도 조금은 보이게 한다 */
export function fillOf(weight: number, min: number, max: number) {
  return 0.12 + (0.88 * (weight - min)) / (max - min);
}

/** 화면에 보여 줄 요일 비중 %(반올림, 표시용) */
export function percents(weights: number[]) {
  const total = weights.reduce((a, b) => a + b, 0);
  return weights.map((w) => (total > 0 ? Math.round((w / total) * 100) : 0));
}

export function sameWeights(a: number[] | null | undefined, b: number[]) {
  return !!a && a.length === b.length && a.every((v, i) => v === b[i]);
}
