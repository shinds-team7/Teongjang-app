/** 1234567 -> "1,234,567" (Intl 미지원 환경 대비 직접 구현) */
export function won(n: number): string {
  const v = Math.round(n);
  const sign = v < 0 ? '-' : '';
  return sign + String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * 달력 칸에 쓰는 짧은 금액(원 글자 없음). 100만 원 미만은 그대로("-120,000"),
 * 100만 원 이상은 만 원 단위로 소수 첫째 자리까지 내림하고 .0은 뺀다("123.4만", "1,000만").
 * 정확한 금액은 날짜를 눌러 보는 내역과 읽어 주는 이름(accessibilityLabel)에 그대로 둔다.
 */
export function calendarAmount(n: number): string {
  const v = Math.abs(Math.round(n));
  if (v < 1_000_000) return won(v);
  const tenths = Math.floor(v / 1000);
  const rest = tenths % 10;
  return `${won(Math.floor(tenths / 10))}${rest ? `.${rest}` : ''}만`;
}

export const DOW = ['일', '월', '화', '수', '목', '금', '토'];
