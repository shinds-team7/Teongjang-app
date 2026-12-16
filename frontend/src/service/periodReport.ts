/** 수입일 리포트: 바로 앞의 같은 일수와 비교한다 */
export function reportRange(start: string, end: string) {
  const a = Date.parse(start + "T00:00:00Z");
  const b = Date.parse(end + "T00:00:00Z");
  const day = 86400000;
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a || b - a >= 366 * day) return;
  const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
  return { start, end, previousStart: iso(a - (b - a) - day), previousEnd: iso(a - day) };
}

/**
 * 월 리포트: 이달 1일~end를 지난달 1일~같은 날짜(지난달이 더 짧으면 말일)와 비교한다.
 * 예: 12-01~12-16 ↔ 11-01~11-16, 03-01~03-31 ↔ 02-01~02-28
 */
export function monthReportRange(end: string) {
  const [y, m, d] = end.split("-").map(Number);
  if (!y || !m || !d) return;
  const iso = (t: Date) => t.toISOString().slice(0, 10);
  const lastDay = new Date(Date.UTC(y, m - 1, 0)).getUTCDate();
  return {
    start: end.slice(0, 8) + "01",
    end,
    previousStart: iso(new Date(Date.UTC(y, m - 2, 1))),
    previousEnd: iso(new Date(Date.UTC(y, m - 2, Math.min(d, lastDay)))),
  };
}
