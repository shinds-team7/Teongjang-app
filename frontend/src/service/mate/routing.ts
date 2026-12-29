import { intentSystem, resolve, type Action, type Ctx } from "./intent";

function multipleRequests(text: string) {
  return /그리고|하고|(?:예산|지출|생활비|내역|금액|소비|기록)(?:이?랑|과|와)|[.!?？,]\s*[가-힣]/.test(text);
}

// Reuse the validator. Never promote a recovered transaction or a generic fallback.
export function directAction(text: string, ctx: Ctx): Action | undefined {
  const q = text.replace(/\s/g, "");
  if (/^(?:안녕(?:하세요)?|반가워|넌누구야|너누구야|자기소개해줘)[.!?~ㅋㅎ]*$/.test(q)) return { kind: "other", social: "hello" };
  if (/^(?:고마워|고마워요|감사합니다|고맙다|땡큐)[.!~ㅋㅎ]*$/.test(q)) return { kind: "other", social: "thanks" };
  const action = resolve(null, text, ctx);
  if (action.kind === "ask" && (action.direct || action.offer)) return action;
  if (multipleRequests(text)) return;
  if (action.kind === "simulate"
      && (ctx.lastSpend || /써도|쓰면|먹어도|사도|저축하면|결제해도|질러도|긁어도|나가면|쓸까/.test(q))) return action;
  if (action.kind === "budget" || action.kind === "datedBudget" || action.kind === "spending") {
    if (/기록해|추가|수정|등록|취소|말고|바꿔|고쳐|삭제|아니|저장/.test(q)) return;
    if (/^(?:나|난|내가)?(?:오늘|이번주|금주|요번주)(?:하루)?(?:예산|생활비|남은돈|지갑사정|쓸몫|쓸수있는돈|여유금액|가용금액)(?:얼마|알려|보여|어때|어느|궁금|확인|조회|좀알려|알수|봐줄)/.test(q)
        || /^(?:오늘|내일|모레)(?:은|에)?(?:얼마(?:까지)?(?:쓸수있어|써도돼)?|(?:예산|생활비)(?:은|는)?(?:얼마|알려줘|보여줘)?(?:예요|야)?)[?？!]*$/.test(q)
        || /총지출|분류별|지출분류|많이쓴항목|지출이큰항목|소비가큰항목|카테고리별|항목별|가게별|얼마(?:나)?(?:썼|씀|썻)|월급날까지|수입일까지/.test(q)
        || /^(?:이번주|요번주|금주)(?:예산|생활비)/.test(q)
        || (ctx.offer && /^(?:응|네|그래|좋아)[.!]*$/.test(q))) return action;
  }
}

// Character bigram nearest neighbour. Only synthetic examples enter the prompt.
// Similarity selects instructions, never the action, amount or date.
const examples = [
  ["lookup", "요즘 어디에 돈을 많이 쓰는 편이야", { intent: "SPENDING", focus: "category" }],
  ["lookup", "지난달에 제일 자주 간 곳은 어디야", { intent: "SPENDING", focus: "merchant" }],
  ["lookup", "이번 달에 돈 안 쓴 날이 며칠이야", { intent: "SPENDING", focus: "norecord" }],
  ["lookup", "이번 주에 쓸 수 있는 돈 알려줘", { intent: "BUDGET", scope: "week" }],
  ["entry", "어제 빵집 3200원 적어줘", { intent: "RECORD", items: [{ type: "EXPENSE", title: "빵집", amount: 3200, when: "어제" }] }],
  ["entry", "마지막 기록을 7800원으로 고쳐줘", { intent: "EDIT", target: "last", amount: 7800 }],
  ["entry", "내일 영화 약속 잡아줘", { intent: "PLAN", title: "영화", when: "내일" }],
  ["entry", "오늘 용돈 2만원 받았어", { intent: "RECORD", items: [{ type: "INCOME", title: "용돈", amount: 20000, when: "오늘" }] }],
] as const;

function grams(text: string) {
  const s = text.replace(/[\s?!？,.]/g, "").replace(/\d+/g, "#");
  return new Set(Array.from(s.slice(1), (_, i) => s.slice(i, i + 2)));
}
const indexed = examples.map(([group, question, output]) => ({ group, question, output, keys: grams(question) }));

export function promptFor(text: string, ctx: Ctx) {
  if (ctx.pendingPlan || ctx.lastSpend || ctx.focusDate || multipleRequests(text) || /말고|아니|하지|않|취소/.test(text)) return intentSystem(ctx);
  const input = grams(text);
  const ranked = indexed.map(example => {
    let common = 0;
    for (const key of example.keys) if (input.has(key)) common++;
    return { ...example, score: 2 * common / (input.size + example.keys.size) };
  }).sort((a, b) => b.score - a.score);
  const [best, second] = ranked;
  if (best.score < 0.55 || best.score - second.score < 0.15) return intentSystem(ctx);
  const entry = /적어줘|기록해|고쳐줘|잡아줘|받았어/.test(text.replace(/\s/g, ""));
  if (entry !== (best.group === "entry") || (entry && /[?？]|얼마|예산|써도/.test(text))) return intentSystem(ctx);
  return intentSystem(ctx, best.group) +
    `\n해당하지 않으면 OTHER. 예시의 값은 복사하지 않는다.\n예시 입력: ${best.question}\n예시 출력: ${JSON.stringify(best.output)}`;
}
