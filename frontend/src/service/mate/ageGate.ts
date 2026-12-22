// AI 메이트 만 18세 이상 확인(ML Kit GenAI 추가 약관). 가계부 전체 이용 연령(만 14세)은 그대로다.
// 생년월일은 묻지 않고 "만 18세 이상이에요"를 누른 사실만 기기에 저장한다. Pure, unit-tested (test/mate-age-gate.test.cjs).

export const ADULT_KEY = "mate.adultConfirmed";
export const ADULT_YES = "yes";

/**
 * Whether to ask before touching Gemini Nano. Not asked where the app cannot use GenAI at all, so those users
 * see the existing notice without an extra step: no Nano module (web, iOS, older builds) or Android below 8.0
 * (API 26, where the module answers "unsupported" without loading ML Kit).
 */
export function needsAgeCheck(env: { present: boolean; os: string; version: number | string }) {
  if (!env.present) return false;
  if (env.os === "android" && Number(env.version) < 26) return false;
  return true;
}

export const adultConfirmed = (stored: string | null | undefined) => stored === ADULT_YES;
