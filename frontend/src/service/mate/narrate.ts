// Step 3 (optional): after the app's own sentence (with the exact numbers), Gemini Nano may add a short
// comment in the chosen mate's tone: what it means and what to try. The comment carries NO numbers at all,
// so it cannot swap amounts, drop a minus sign or change units. A comment that has any number (digits or
// Korean numerals), claims a change to the ledger, mentions a feature the app lacks, or says the opposite of
// the facts (more ↔ less, room ↔ over) is dropped and only the app's sentence is shown.
import type { MateId } from "../chatbot/model";
import type { Direction } from "./answer";
import { amounts } from "./korean";

const TONE: Record<MateId, string> = {
  ANALYST: "러시안 블루 루카. 차분한 존댓말 해요체로 기록에서 알 수 있는 차이를 짚는다.",
  FRIEND: "랙돌 모리. 친구에게 하듯 다정한 반말로 공감한다. 존댓말은 쓰지 않는다.",
  COACH: "벵갈 탄이. 짧은 반말로 지금 해볼 행동을 제안한다. 존댓말, 비난, 훈계는 피한다.",
};

export function narrateSystem(mate: MateId) {
  return `너는 가계부 앱 '텅장관리'의 AI 메이트다. 앱이 [사실]의 숫자를 이미 화면에 보여 줬다. 너는 그 뒤에 붙일 한마디만 아래 말투에 맞춰 한국어 한 문장으로 쓴다. 고양이 흉내나 인사는 생략한다.
- 숫자·금액·날짜·퍼센트를 절대 쓰지 않는다. "많이", "조금", "여유 있게"처럼 말로만 표현한다.
- [사실]이 말하는 방향(남았는지·넘었는지, 더 썼는지·덜 썼는지)을 바꾸지 않는다.
- 해석이나 다음에 해 볼 만한 일 하나를 말한다. 비난하지 않는다.
- [사실]에 없는 내용(계좌 연결, 자동 수집, 투자·대출)은 말하지 않는다. 기록했다·바꿨다고 말하지 않는다.
- 목록·표·제목·이모지 없이 문장으로.
말투: ${TONE[mate]}`;
}

/** The user's words go in as quoted data, after the facts. Ledger titles inside facts are data too. */
export function narratePrompt(question: string, facts: string[]) {
  return `[사실]\n${facts.map((f) => `- ${f}`).join("\n")}\n\n[사용자 질문]\n"${question.slice(0, 300).replace(/"/g, "'")}"`;
}

const PROMISE = /기록했|저장했|등록했|바꿨|바꿔\s?놨|변경했|반영했|삭제했|지웠|추가했|넣었|넣어\s?(뒀|놨)/;
const FORBIDDEN = /계좌\s?연결|자동\s?수집|최근\s?6개월|투자|대출/;
/** Digits, percent, and counted Korean numerals (세 번, 두 건). Korean money words are caught by amounts(). */
const NUMBER = /\d|퍼센트|%|(?:^|\s)(두|세|네|다섯|여섯|일곱|여덟|아홉|열|[이삼사오육칠팔구십백]+)\s?(번|건|곳|개|군데|배|일|주|달)(?=\s|[을를이가에은는도요]|$)/;
const SAYS: Record<Direction, RegExp> = {
  room: /남(아|았|을|는)|여유|넉넉|아직\s?(괜찮|쓸 수)/,
  over: /넘(었|어|게|는|을)|초과|부족|모자(라|랐)|빠듯|여유가?\s*없/,
  more: /더\s?(많이\s?)?썼|늘었|늘어났|증가|많아졌/,
  less: /덜\s?썼|줄었|줄어들|감소|적어졌|아꼈/,
};
const OPPOSITE: Record<Direction, Direction> = { room: "over", over: "room", more: "less", less: "more" };

/** The model's comment, or null when it must not be shown. */
export function acceptComment(reply: string, direction?: Direction, mate: MateId = "ANALYST"): string | null {
  const text = reply
    .replace(/^#+\s*/gm, "")
    .replace(/^\s*[-*]\s+/gm, "")
    .replace(/\*\*/g, "")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!text || text.length > 200 || /한심|정신\s*차|낭비벽|왜\s*그렇게\s*썼|무책임|참으세요|굶으세요/.test(text)) return null;
  // A conversational aside must not switch register mid-answer or echo a tautology.
  if (mate !== "ANALYST" && /(?:요|습니다|입니다|세요)(?:[.?!]|$)/.test(text)) return null;
  if (mate === "ANALYST" && /(?:같아|겠네|을까|떨까|하자|해봐|거야|괜찮아|하면 돼)(?:[.?!]|$)|보여줍니다|보여 줍니다/.test(text)) return null;
  if (/굶어|참아라|계획대로|잘 관리하고|보여 줍니다|보여줍니다/.test(text)) return null;
  if (PROMISE.test(text) || FORBIDDEN.test(text)) return null;
  if (NUMBER.test(text) || amounts(text).length) return null;
  if (direction && SAYS[OPPOSITE[direction]].test(text)) return null;
  return text;
}

/** What the bubble shows: the app's sentence, then the comment when there is one. */
export const withComment = (text: string, comment: string | null) =>
  comment && !text.includes(comment) ? `${text}\n${comment}` : text;
