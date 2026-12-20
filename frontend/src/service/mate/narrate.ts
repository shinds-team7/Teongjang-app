// Step 3 (optional): Gemini Nano re-words the app's facts in the chosen mate's tone.
// The facts are the only source of numbers. A reply that mentions any number not in the facts,
// promises to save something, or is empty falls back to the app's own sentence.
import type { MateId } from "../chatbot/model";

const TONE: Record<MateId, string> = {
  ANALYST: "차분한 분석가. 숫자를 먼저 말하고 결론을 짧게.",
  FRIEND: "다정한 친구. 짧게 공감하고 부드럽게.",
  COACH: "솔직한 조언가. 돌려 말하지 않되 비난하거나 훈계하지 않는다.",
};

export function narrateSystem(mate: MateId) {
  return `너는 가계부 앱 '텅장관리'의 AI 메이트다. [사실]만 보고 사용자 질문에 한국어 해요체로 1~3문장 답한다.
- 숫자·날짜·이름은 [사실]에 있는 것만 그대로 쓴다. 새로 계산하거나 지어내지 않는다.
- [사실]에 없는 내용(계좌 연결, 자동 수집, 투자 추천)은 말하지 않는다. 기록했다·바꿨다고 말하지 않는다.
- 목록·표·제목 없이 문장으로. 이모지는 쓰지 않는다. 강조는 **굵게**만.
말투: ${TONE[mate]}`;
}

/** The user's words go in as quoted data, after the facts. Ledger titles inside facts are data too. */
export function narratePrompt(question: string, facts: string[]) {
  return `[사실]\n${facts.map((f) => `- ${f}`).join("\n")}\n\n[사용자 질문]\n"${question.slice(0, 300).replace(/"/g, "'")}"`;
}

/** Every number written in the text ("48,000원", "41%", "12월 19일", "3번" → 48000, 41, 12, 19, 3). */
export function numbersIn(text: string): number[] {
  return [...text.replace(/(\d),(?=\d{3})/g, "$1").matchAll(/\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));
}

const PROMISE = /기록했|저장했|등록했|바꿨|변경했|반영했|삭제했|지웠/;
const FORBIDDEN = /계좌\s?연결|자동\s?수집|최근\s?6개월|투자|대출/;

/**
 * Keeps the model's sentence only when it is short, adds no number that the facts lack,
 * and claims no change to the ledger. Otherwise the app's sentence is used.
 */
export function acceptReply(reply: string, facts: string[], fallback: string): string {
  const text = reply
    .replace(/^#+\s*/gm, "")
    .replace(/^\s*[-*]\s+/gm, "")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "")
    .trim();
  if (!text || text.length > 400) return fallback;
  if (PROMISE.test(text) || FORBIDDEN.test(text)) return fallback;
  const allowed = new Set(facts.flatMap(numbersIn));
  if (numbersIn(text).some((n) => !allowed.has(n))) return fallback;
  return text;
}
