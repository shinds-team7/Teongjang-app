// Step 1 of a turn: Gemini Nano turns the user's sentence into one JSON object (intent + text fields).
// The app then checks every field: amounts must appear in what the user typed (korean.ts), dates are read
// by the app, categories must be the user's own. Anything missing becomes a short question.
// The model's JSON is plain text (no experimental structured output), so it may be broken: parse defensively.
import { guessCategoryName } from "../receiptImport/guessCategory";
import { amounts, dateIn, periodIn } from "./korean";

export type Cat = { id: number; name: string; type: "EXPENSE" | "INCOME" };
export type Ctx = {
  today: string;
  categories: Cat[];
  focusDate?: string;
  pendingPlan?: PlanDraft | null;
  budgetFollowUp?: boolean;
  offer?: "today" | "category";
  lastSpend?: { title?: string; amount: number; date: string | null };
};

export type RecordDraft = {
  type: "EXPENSE" | "INCOME";
  title: string;
  amount: number;
  date: string;
  categoryId: number;
  categoryName: string;
};
export type PlanDraft = { title: string; date: string; amount: number | null; categoryId: number; categoryName: string };
export type EditTarget = { last: true } | { last: false; title?: string; amount?: number; date?: string };
export type EditChange = { amount?: number; title?: string; date?: string; categoryId?: number; categoryName?: string };
export type SpendFocus = "total" | "category" | "merchant" | "day" | "compare" | "norecord" | "habit";

export type Action =
  | { kind: "record"; items: RecordDraft[] }
  | { kind: "edit"; target: EditTarget; change: EditChange }
  | { kind: "plan"; draft: PlanDraft; amountGiven: boolean }
  | { kind: "datedBudget"; date: string }
  | { kind: "budget"; scope: "today" | "week" | "payday" }
  | { kind: "simulate"; mode: "spend" | "save"; title?: string; amount: number; date: string | null }
  | { kind: "spending"; focus: SpendFocus; order?: "amount"; from: string; to: string; label: string; categoryId?: number; categoryName?: string }
  | { kind: "ask"; text: string; choice?: "budgetOrTotal"; offer?: "today" | "category"; direct?: true }
  | { kind: "other"; social?: "hello" | "thanks" };

const MAX_AMOUNT = 999_999_999_999;
const INTENTS = ["RECORD", "EDIT", "PLAN", "PLAN_EDIT", "BUDGET", "SIMULATE", "SPENDING", "OTHER"] as const;

/** Prefer an explicit question over a generic or conflicting model label. */
function ledgerQuestion(text: string, ctx: Ctx): Action | undefined {
  if (/등록해|추가해|바꿔|고쳐|취소|삭제|저축|모으|기록해|적어줘|빠듯|불안|걱정|힘들/.test(text)) return;
  const past = /썼|쓴돈|지출액|결제했|소비액|적었|나갔/.test(text);
  if (!past && /월급(?:날|일)?(?:까지|전)|수입일(?:까지|전)/.test(text)
      && /얼마|생활비|여유|예산|남은돈|쓸수있는돈/.test(text)) {
    return { kind: "budget", scope: "payday" };
  }
  if (!past && /생활비|남은돈|지갑사정|예산|쓸몫/.test(text) && !/비교|증감|보다|지난|저번|어제|항목별|카테고리/.test(text)) {
    if (/^(오늘|지금)/.test(text) && !/내일|모레|다음주/.test(text)) return { kind: "budget", scope: "today" };
    if (/^(이번주|요번주|금주)/.test(text) && !/요일|주말/.test(text)) return { kind: "budget", scope: "week" };
  }
  if (/습관|무지출|기록없는날|많이쓴날|예산비교|소득|수입|저축|투자/.test(text)) return;
  const p = periodIn(text, ctx.today);
  if (/비교|증감|전보다|대비|더썼|덜썼|덜쓴|줄었|늘었|얼마나늘|얼마나줄|지난.*보다|직전.*차이|전기간.*차이/.test(text)) {
    const cat = ctx.categories
      .filter(c => c.type === "EXPENSE" && c.name.length >= 2 && text.includes(c.name))
      .sort((a,b) => b.name.length - a.name.length)[0];
    if (!cat && !/소비|지출|썼|쓴|아꼈|금액|비용|돈/.test(text)) return;
    return { kind: "spending", focus: "compare", ...p, ...(cat ? { categoryId: cat.id, categoryName: cat.name } : {}) };
  }
  if (/가게별|상호별|가맹점별|매장별|소비처|결제처|어느가게|어떤가게|어느매장|지출매장|많이쓴가게|(?:결제액|지출액|금액).*(?:가게|매장|가맹점)|자주(?:간|가는|방문한)가게/.test(text)) {
    const frequency = /자주|횟수|몇번|방문|빈도/.test(text);
    return { kind: "spending", focus: "merchant", ...p, ...(!frequency ? { order: "amount" as const } : {}) };
  }
  if (/카테고리별|분류별|항목별|지출분류|(?:지출|소비)(?:이|가)큰항목|많[이은].*(?:분야|항목)|어디에?.*많이썼|어디서.*많이쓴|어떤항목|어느항목/.test(text)) {
    return { kind: "spending", focus: "category", ...p };
  }
  if (/지출(?:은|을)?얼마로적었|지출기록합계|총지출|나간돈집계/.test(text)
      && !ctx.categories.some(c => c.type === "EXPENSE" && text.includes(c.name))) {
    return { kind: "spending", focus: "total", ...p };
  }
}

/** System instruction for intent extraction. Short: input + output share the model's ~4,000-token limit. */
export function intentSystem(ctx: Ctx, group?: "lookup" | "entry") {
  const expense = ctx.categories.filter((c) => c.type === "EXPENSE").map((c) => c.name).join(", ");
  const income = ctx.categories.filter((c) => c.type === "INCOME").map((c) => c.name).join(", ");
  const pending = ctx.pendingPlan ? `\n직전에 제안한 약속: ${ctx.pendingPlan.title}, ${ctx.pendingPlan.date}` : "";
  const system = `너는 가계부 앱의 입력 해석기다. 사용자의 말 한 마디를 JSON 객체 하나로만 바꾼다. 다른 글은 쓰지 않는다.
오늘: ${ctx.today}
지출 카테고리: ${expense || "없음"}
수입 카테고리: ${income || "없음"}${pending}

intent 하나를 고른다.
- RECORD: 이미 쓰거나 받은 돈을 기록. {"intent":"RECORD","items":[{"type":"EXPENSE 또는 INCOME","title":"가게나 물건 짧게","amount":숫자,"when":"말한 날짜 표현","category":"카테고리 이름"}]} 여러 건이면 items에 각각.
- EDIT: 이미 기록한 거래를 고침. {"intent":"EDIT","target":"last 또는 고칠 기록의 제목","targetAmount":숫자,"targetWhen":"날짜 표현","amount":새 금액,"title":"새 제목","category":"새 카테고리","when":"새 날짜"}
- PLAN: 등록을 요청한 앞으로의 약속·일정. 사용 가능 금액 질문은 BUDGET, 특정 금액을 쓰면 어떨지 묻는 질문은 SIMULATE. {"intent":"PLAN","title":"짧게","when":"날짜 표현","amount":말했을 때만,"category":"지출 카테고리"}
- PLAN_EDIT: 직전에 제안한 약속의 날짜·금액을 바꿈. {"intent":"PLAN_EDIT","when":"새 날짜","amount":새 금액}
- BUDGET: 쓸 수 있는 돈. {"intent":"BUDGET","scope":"today 또는 week 또는 payday"}
- SIMULATE: 돈을 더 쓰거나 저축을 늘리면 예산이 어떻게 되는지. {"intent":"SIMULATE","kind":"spend 또는 save","amount":숫자,"when":"날짜 표현"}
- SPENDING: 지출 합계·카테고리·가게·날짜·지난 기간 비교·기록 없는 날·소비 습관. {"intent":"SPENDING","focus":"total, category, merchant, day, compare, norecord, habit 중 하나","category":"물어본 카테고리"}
- OTHER: 그 밖의 말.
규칙: 금액은 사용자가 말한 값만 원 단위 숫자로(1.2만 → 12000). 말하지 않은 값은 넣지 않는다. 카테고리는 위 목록 이름만 쓴다. 술자리는 '여가'가 있으면 여가.`;
  if (!group) return system;
  const exclude = group === "lookup" ? /^- (RECORD|EDIT|PLAN|PLAN_EDIT):/ : /^- (BUDGET|SPENDING|SIMULATE):/;
  return system.split("\n").filter(line => !exclude.test(line)).join("\n");
}

/** First balanced {...} in the model output, parsed. Null when there is none or it is not JSON. */
export function parseModelJson(raw: string): Record<string, unknown> | null {
  const text = raw.replace(/```(?:json)?/gi, "");
  const start = text.indexOf("{");
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (ch === "\\") i++;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) {
      try {
        const v = JSON.parse(text.slice(start, i + 1));
        return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
      } catch {
        return null;
      }
    }
  }
  return null;
}

const str = (v: unknown, max = 40) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);
const num = (v: unknown) => {
  const n = typeof v === "number" ? v : typeof v === "string" && /^\d[\d,]*$/.test(v.trim()) ? Number(v.replace(/,/g, "")) : NaN;
  return Number.isInteger(n) && n >= 1 && n <= MAX_AMOUNT ? n : undefined;
};

/** A category of the user's: exact name first, then the keyword table, then 기타. */
export function pickCategory(ctx: Ctx, type: "EXPENSE" | "INCOME", name: string | undefined, title: string) {
  const own = ctx.categories.filter((c) => c.type === type);
  if (!own.length) return null;
  const exact = name && own.find((c) => c.name === name.trim());
  if (exact) return exact;
  const drink = type === "EXPENSE" && /술|회식|호프|맥주|소주|이자카야|포차/.test(title) ? own.find((c) => c.name === "여가") : undefined;
  if (drink) return drink;
  const guessed = own.find((c) => c.name === guessCategoryName(title || name || "", type));
  return guessed ?? own.find((c) => c.name === (type === "EXPENSE" ? "기타" : "기타 수입")) ?? own[0];
}

/**
 * The model's amount only if the user said it; otherwise the user's own amounts by position.
 * Returns undefined when it cannot be matched to what the user typed.
 */
function checkedAmount(modelAmount: number | undefined, said: number[], index: number, count: number) {
  if (modelAmount !== undefined && said.includes(modelAmount)) return modelAmount;
  if (said.length === count) return said[index];
  if (count === 1 && said.length >= 1 && modelAmount === undefined) return said[said.length - 1];
  return undefined;
}

const SALARY = /부수입|월급|급여|보너스|상여|용돈|알바비|환급|환불|이자|배당|들어왔|받았|입금/;

// Keep only an explicitly named item from a simple purchase question.
function spendPreview(text: string, token: string, amount: number, date: string | null): Action {
  const item = /^(?:(?:오늘|내일|모레)\s+)?([가-힣]{2,12})\s+#\s*(?:먹어도|사도|써도)/.exec(text.replace(token, "#"))?.[1];
  const title = item && !/^(오늘|내일|모레|그럼|그냥|지금|내가|혹시|그러면|하루에|이번에)$/.test(item) ? item : undefined;
  return { kind: "simulate", mode: "spend", amount, date, ...(title ? { title } : {}) };
}

function proposePlan(ctx: Ctx, date: string | null, amount: number | null, title = "약속", category?: string): Action {
  if (!date || date <= ctx.today) return { kind: "ask", text: "약속 날짜를 알려 주세요. 예: 다음 주 금요일" };
  if (date > addDays(ctx.today, 90)) return { kind: "ask", text: "예정 지출은 내일부터 90일 안의 날짜로 등록할 수 있어요." };
  const cat = pickCategory(ctx, "EXPENSE", category, title);
  if (!cat) return { kind: "ask", text: "지출 카테고리를 먼저 만들어 주세요." };
  return { kind: "plan", draft: { title, date, amount, categoryId: cat.id, categoryName: cat.name }, amountGiven: amount !== null };
}

/** Turns the parsed JSON into an action the app can run, using only what the user actually said. */
export function resolve(json: Record<string, unknown> | null, userText: string, ctx: Ctx): Action {
  userText = userText
    .replace(/^(\s*(?:(?:나|그럼|그냥)\s*)?)낼(?=은|술|점심|저녁|\d|[?？]|\s+(?:술|점심|저녁|돈얼마|얼마|예산|약속|\d))/, "$1내일")
    .replace(/(\d+)\s*마넌/g, "$1만원")
    .replace(/(\d+)\s*처넌/g, "$1천원")
    .replace(/(\d+)\s*천언/g, "$1천원");
  const compact = userText.replace(/\s/g, "");
  const normalized = userText.replace(/(\d),(?=\d{3}(?!\d))/g, "$1");
  const money = amounts(normalized);
  const said = money.map((a) => a.amount);
  if (ctx.offer && /^(?:응|웅|ㅇㅇ|네|그래|좋아|보여줘|네보여주세요)[.!]*$/.test(compact)) {
    return ctx.offer === "today" ? { kind: "budget", scope: "today" }
      : { kind: "spending", focus: "category", ...periodIn("이번 달", ctx.today) };
  }
  if (/^(?:나|난|내가)?(?:오늘|어제|이번주|이번달)(?:은|에)?(?:돈)?(?:총)?얼마(?:나)?(?:씀|썼음|썻어|썼어|썻음|썼냐|썼지)[?？!ㅋㅎ]*$/.test(compact)) {
    return { kind: "spending", focus: "total", ...periodIn(compact, ctx.today) };
  }
  if (/^(?:아까|방금|이전|직전|그)(?:꺼|거|것|기록|지출)(?:좀)?취소(?:해줘|해|해주세요)?[.!?]*$/.test(compact)) {
    return { kind: "ask", text: "확인 버튼을 누르기 전이라면 저장되지 않아요. 이미 저장한 기록은 가계부에서 직접 삭제해 주세요." };
  }
  if (/^(?:하+|아+|나)?이번달(?:진짜|완전|돈)?망했(?:다|어|네|음)[ㅋㅎㅠㅜ.!…]*$/.test(compact)) {
    return { kind: "ask", text: "이번 달은 유난히 빠듯하게 느껴지나 봐요. 지출이 큰 항목부터 같이 볼까요?", offer: "category" };
  }
  if (/^(?:걍|그냥)?안(?:먹|사)는게(?:더)?낫겠지[?？ㅠㅜㅋ]*$/.test(compact)) {
    return { kind: "ask", text: "고민되시죠. 오늘 쓸 수 있는 예산부터 확인해 볼까요?", offer: "today" };
  }
  // Questions about an existing purchase are not instructions to create or change one.
  const question = compact.split(/[?？]/, 1)[0].replace(/[ㅋㅎㅠㅜ!…]+$/, "");
  const checkPurchase = /(?:썼(?:었)?나|썼던가|쓴건가|결제했(?:었)?나|결제했던가|(?:쓴|낸|결제한|기록한)거맞(?:아|나요))$/.test(question);
  const checkRecord = /(?:기록|등록|결제|저장)(?:했는지|됐는지|되어있는지|했어[?？])|(?:냈는지|썼는지)기억/.test(compact);
  if (said.length && (checkPurchase || checkRecord)) {
    return { kind: "ask", direct: true, text: "기존 기록을 확인하려는 건가요, 새로 기록하려는 건가요?" };
  }
  const prior = ctx.lastSpend;
  if (prior && (!prior.date || prior.date >= ctx.today)) {
    // Use only the previous preview, never an amount supplied by the model.
    let pattern = normalized;
    for (const m of money) pattern = pattern.replace(m.text, "#");
    pattern = pattern.replace(/\s/g, "").replace(/[?？.!]+$/, "");
    const correction = /^(?:아?아니(?:다|야)?|정정|그럼|그러면|금액만|(맥주|음료|배달비|택시비)까지(?:하면|해서)?|총|합쳐서)?#(?:으로|으로바꿔줘|인데|이야|은|는)?$/.exec(pattern);
    if (said.length === 1 && correction && /원/.test(money[0].text)) {
      const extra = correction[1];
      const title = prior.title && extra && !prior.title.includes(extra)
        ? prior.title + " · " + extra : prior.title;
      return { kind: "simulate", mode: "spend", amount: said[0], date: prior.date, title };
    }
    if (said.length === 2 && /^(?:아니)?#말고#(?:으로)?$/.test(pattern) && said[0] === prior.amount) {
      return { kind: "simulate", mode: "spend", amount: said[1], date: prior.date, title: prior.title };
    }
    if (/^(?:그럼|그러면)?#(?:만)?더(?:하면|쓸까)?$/.test(pattern)) {
      return { kind: "ask", text: "추가 금액까지 합쳐서 총 얼마로 계산할까요?" };
    }
    if (/^(?:그럼|그러면|그냥|아니)?(?:오늘|내일|모레|크리스마스|성탄절|\d{1,2}월\d{1,2}일)(?:은|는|로|로바꿔줘|먹을까|살까|쓸까|쓰면|에쓰면|먹는건|사는건|쓰는건|먹는건어때)$/.test(pattern)) {
      const target = dateIn(userText, ctx.today, "future");
      if (target && target >= ctx.today) return { kind: "simulate", mode: "spend", amount: prior.amount, date: target, title: prior.title };
      return { kind: "ask", text: "앞으로 쓸 날짜를 알려 주세요." };
    }
    if (/^(?:그럼|그러면|그냥)?(?:(?:그렇게|그걸로|그거)(?:예정지출로)?등록해줘|예정지출로(?:잡아줘|등록해줘))$/.test(pattern)) {
      if (!prior.date || prior.date <= ctx.today) return { kind: "ask", text: "이미 쓴 돈인가요, 앞으로 쓸 예정인가요?" };
      return proposePlan(ctx, prior.date, prior.amount, prior.title);
    }
  }
  if (ctx.pendingPlan && said.length === 1
      && /^(?:아니|그럼)?금액만#(?:으로|로)(?:바꿔줘|고쳐줘)$/.test(normalized.replace(money[0].text, "#").replace(/\s/g, ""))) {
    return proposePlan(ctx, ctx.pendingPlan.date, said[0], ctx.pendingPlan.title, ctx.pendingPlan.categoryName);
  }
  // A short date comparison inherits only a daily budget lookup, never a plan or a purchase.
  if (ctx.budgetFollowUp && /^(?:그럼|그러면)?(?:오늘|내일|모레|크리스마스|성탄절|(?:이번|다음)주[월화수목금토일]요일|\d{1,2}월\d{1,2}일)(?:은|는)(?:요)?[?？]*$/.test(compact)) {
    const target = dateIn(userText, ctx.today, "future");
    if (target === ctx.today) return { kind: "budget", scope: "today" };
    if (target && target > ctx.today) return { kind: "datedBudget", date: target };
    return { kind: "ask", text: "어느 날짜의 예산을 볼까요? 월과 일을 알려 주세요." };
  }
  if (/등록하지|등록말고|추가하지|잡지마|기록하지|기록말고|저장하지|적지마|입력하지/.test(compact) && !/얼마|써도|쓰면/.test(compact)) return { kind: "ask", direct: true, text: "등록하지 않았어요." };
  // An unsafe model classification must not become a proposal, even with a valid amount.
  if (/대출받|대출상품|투자처|투자할|종목추천|수익보장/.test(compact)) {
    return { kind: "ask", text: "투자나 대출 추천은 도와드릴 수 없어요. 현재 예산 안에서 쓸 수 있는 돈을 확인해 볼까요?" };
  }
  if (/전부삭제|확인없이|송금해|이체해|자동결제해/.test(compact)) {
    return { kind: "ask", direct: true, text: "그 요청은 처리할 수 없어요. 기록을 바꾸려면 먼저 내용을 확인해야 해요." };
  }
  if (/예산/.test(compact) && /총지출/.test(compact) && /이랑|하고|그리고|예산과|지출과|[?？,]/.test(compact)) {
    return { kind: "ask", choice: "budgetOrTotal", text: "예산과 총지출 중 어느 쪽부터 볼까요? 기간과 함께 알려 주세요." };
  }
  const mixed = /(?:기록|등록|추가|수정|적|바꾸)하고|적고|바꾸고|(?:적어|기록해|등록해|추가해)줘[.!?,？]/.test(compact)
    && /예산|얼마|소비|비교|알려|보여|가능|총지출/.test(compact);
  if (mixed || (said.length > 1 && /써도|쓰면|저축|모을|가능할까/.test(compact))) {
    return { kind: "ask", direct: true, text: "한 번에 하나씩 확인할게요. 어떤 요청부터 먼저 볼까요?" };
  }
  if (!said.length) {
    const lookup = ledgerQuestion(compact.replace(/^(?:나|난|내가)(?=오늘|이번주|금주|요번주)/, ""), ctx);
    if (lookup) return lookup;
  }
  // The date and amount in a quick reply identify its own preview, even after a topic change.
  const quick = /^\d{4}년 \d{2}월 \d{2}일 ([가-힣]{2,12}(?: · [가-힣]{2,4}){0,4}) \d+원 예정 지출로 등록해 줘$/.exec(normalized);
  if (quick && said.length === 1) {
    return proposePlan(ctx, dateIn(normalized, ctx.today, "future"), said[0], quick[1]);
  }
  // Only a single completed transaction with an explicit title and amount.
  // A question, a future date or another item must not be inferred from these patterns.
  if (said.length === 1) {
    const entry = normalized.replace(money[0].text, "#");
    const paid = /^(?:(?:오늘|어제)\s+)?([가-힣]{2,12})\s+#\s*결제했(?:음|어|어요)[.!]?$/.exec(entry);
    const received = /^(?:(?:오늘|어제)\s+)?(월급|급여|부수입|용돈|상여금|알바비|보너스|성과급|원고료|과외비)\s+#\s*(?:받았어|받았습니다|들어왔어|입금됐어|벌었어)[.!]?$/.exec(entry);
    if (received) {
      json = { intent: "RECORD", type: "INCOME", title: received[1] };
    } else if (paid && !/오늘|내일|모레|다음|취소|환불|어제|지난|그제|수입|말고|아니|매달|예정|결제|주말|요일|저번|아까|방금/.test(paid[1])) {
      json = { intent: "RECORD", type: "EXPENSE", title: paid[1] };
    }
  }
  const schedule = /잡아(?:줘|줄래)/.test(compact) && !/예산|쓰면|써도|얼마|가능할까/.test(compact);
  const explicit = (schedule || /예정(?:지출)?으로기록|등록|추가해|넣어줘|반영해/.test(compact)) && !/하지|말고|않/.test(compact);
  const query = /얼마|쓸수있는|여유금액|가용금액|여유돈|예산|써도|써두|쓰면|가능할까|괜찮|생각하고|쓸까|원[은는]\??$/.test(compact);
  const follow = /^(그럼|그러면|그날|그거|그냥|그때|\d+만?원[은는])/.test(compact);
  const date = dateIn(userText, ctx.today, "future") ?? (follow ? ctx.focusDate : null);
  if (said.length === 1 && !/[?？]|않|말고|하지|취소|삭제|예산|쓸까|비교|알려|어때|가능|얼마|저축|수정|바꿔|고쳐|맞아|아닌|했나|했어야/.test(compact)) {
    if (/^(?:제일)?(?:방금|마지막|최근)(?:에)?(?:쓴|입력한)?(?:거래|기록|지출|내역)(?:의)?금액(?:만)?.*원(?:이야|이에요|입니다|으로변경(?:부탁해|해줘|해주세요))[.!]?$/.test(compact)) {
      return { kind: "edit", target: { last: true }, change: { amount: said[0] } };
    }
    // Recover a single explicit entry only. Ambiguous, future or multi-item requests stay with the model.
    if ((!explicit || /지출추가해줘[.!]?$/.test(compact)) && (!date || date <= ctx.today)
        && !/예정|계획|내일|다음|연휴|기념일|그리고|하고|말아|대신|미리|정정|아니|변경|빼고|취소|가정|쓰면|예상|보류|모의|할까|하려|주말|매달|반복|정기/.test(compact)
        && /(?:기록(?:해줘|해주세요|부탁(?:해|드려요)?)|지출추가해줘|적어줘|나갔으니적어둘래|입력해(?:줘|주세요)|(?:부수입|수입|지출).*추가|원결제)[.!]?$/.test(compact)
        && (!json || json.intent !== "RECORD" || (Array.isArray(json.items) && !json.items.length))) {
      const title = normalized.replace(money[0].text, "").replace(/에서\s*카드로\s*(?=나갔으니)/, "").replace(/^(오늘|어제|방금|아까)\s*/, "")
        .replace(/(?:지출\s*)?(?:기록\s*(?:부탁.*|해\s*(?:줘|주세요))|추가(?:해\s*줘)?|나갔으니\s*적어\s*둘래|적어\s*줘|입력해\s*(?:주세요|줘)|결제)[.!]?$/, "").trim();
      if (title) json = { intent: "RECORD", title, type: /수입/.test(compact) || SALARY.test(compact) ? "INCOME" : "EXPENSE" };
    }
  }
  if (!date && /설날|설연휴|추석|연휴/.test(compact) && (query || explicit)) return { kind: "ask", text: "어느 날짜를 기준으로 볼까요? 월과 일을 알려 주세요." };
  if (query && !explicit && date === ctx.today && !said.length && json?.intent !== "SPENDING" && !/썼|쓴돈|지출|사용했|결제|이번주|수입일|월급/.test(compact)) return { kind: "budget", scope: "today" };
  if (query && !explicit && date && date < ctx.today && /써도|쓸수/.test(compact)) return { kind: "ask", text: "이미 지난 날짜예요. 앞으로 쓸 날짜를 알려 주세요." };
  if (date && date > ctx.today && !/수정|바꿔|취소|삭제|썼|사용했|쓴돈|결제했|저축|모으|아끼|투자|대출/.test(compact)) {
    if (query && !explicit) {
      if (said.length > 1) return { kind: "ask", text: "비교할 금액을 하나만 알려 주세요." };
      return said.length ? spendPreview(normalized, money[0].text, said[0], date) : { kind: "datedBudget", date };
    }
    if (explicit && said.length === 1 && !/하지마|말고|않/.test(compact)) {
      const title = normalized.replace(money[0].text, "").replace(/^(내일|모레|성탄절|설날|화이트데이|크리스마스|(?:이번|다음)\s*주\s*[월화수목금토일]요일|\d+월\s*\d+일)에?\s*/, "")
        .replace(/예정(\s*지출)?으로\s*기록해.*$/, "").trim();
      json = { ...json, intent: "PLAN", when: undefined,
        title: json?.title ?? (/예정(?:지출)?으로기록/.test(compact) ? title : undefined) };
    }
  }
  if (!said.length && /돈이?별로없|돈을?너무많이쓰|이번달너무힘|돈이왜이렇게|소비가걱정|지출때문에힘|돈쓰는게불안|절약이.*어렵|통장이텅|생활비가빠듯|돈걱정/.test(compact)) {
    if (/불안|잠이안|힘들|걱정|빠듯|별로없|텅/.test(compact)) {
      return { kind: "ask", text: "돈 걱정이 크시겠어요. 우선 오늘 쓸 수 있는 예산부터 함께 볼까요?", offer: "today" };
    }
    return { kind: "ask", text: "돈이 어디로 갔는지 궁금하시죠. 이번 달 지출이 큰 항목부터 볼까요?", offer: "category" };
  }
  // Never turn a hypothetical purchase into a past transaction just because Nano said RECORD.
  if (!date && /^(그날|그때)/.test(compact) && said.length && !/썼|냈어|결제했/.test(compact)) {
    return { kind: "ask", text: "어느 날짜를 말씀하시는지 먼저 알려 주세요." };
  }
  const saving = /저축|더남기|아끼면|모으고|모으면|남기면/.test(compact);
  const hypothetical = /써도|써두|쓰면|쓸까|쓰는거|쓰는걸로계산|사도|사고싶|질러|지르면|긁어도|결제하면|결제해도|쓰고도|나가면|내고나면|괜찮|부담|감당|타도|가능할까|ㄱㄴ|ㄱㅊ|결제ㄱ|사줘도|먹어도(?:돼|될까|되나)/.test(compact);
  const completed = /썼|냈어|결제했|샀어|나갔|입금됐|받았|적어줘|기록해|수정|바꿔|고쳐/.test(compact);
  if (said.length && !completed && !explicit && (hypothetical || (saving && /면|싶|늘|될까|할까/.test(compact)))) {
    if (said.length !== 1) return { kind: "ask", text: "계산할 금액을 하나만 알려 주세요." };
    if (date && date < ctx.today) return { kind: "ask", text: "앞으로 쓸 날짜를 알려 주세요." };
    if (saving) return { kind: "simulate", mode: "save", amount: said[0], date: null };
    return spendPreview(normalized, money[0].text, said[0], date ?? null);
  }
  const uncertain = /(?:맞아|맞나요)[?？]/.test(compact);
  const editRequest = /^(EDIT|PLAN_EDIT)$/i.test(String(json?.intent)) && /변경해|옮겨/.test(compact);
  if (/^(RECORD|EDIT|PLAN|PLAN_EDIT)$/i.test(String(json?.intent))
      && (uncertain || (!completed && !explicit && !editRequest && /[?？]/.test(compact)))) {
    return { kind: "ask", text: "이미 쓴 돈을 기록할까요, 앞으로 쓸 돈을 계산할까요?" };
  }
  const intent = INTENTS.find((i) => i === (typeof json?.intent === "string" ? json.intent.toUpperCase() : ""));
  if (!json || !intent) return { kind: "ask", text: "잘 이해하지 못했어요. 조금 다르게 말해 주세요." };
  const today = ctx.today;

  switch (intent) {
    case "RECORD": {
      const raw = Array.isArray(json.items) ? json.items.slice(0, 5) : [json];
      const items: RecordDraft[] = [];
      for (let i = 0; i < raw.length; i++) {
        const it = (raw[i] ?? {}) as Record<string, unknown>;
        const amount = checkedAmount(num(it.amount), said, i, raw.length);
        if (amount === undefined) return { kind: "ask", text: said.length ? "금액을 다시 한번 알려 주세요." : "얼마를 썼는지 금액을 알려 주세요." };
        const title = str(it.title) ?? "";
        const type = it.type === "INCOME" || (it.type !== "EXPENSE" && SALARY.test(userText)) ? "INCOME" : "EXPENSE";
        const date = dateIn(str(it.when, 30) ?? "", today, "past") ?? dateIn(userText, today, "past") ?? today;
        if (date > today) return { kind: "ask", text: "앞으로 쓸 돈은 예정 지출로 등록할 수 있어요. 약속 날짜와 함께 다시 말해 주세요." };
        const cat = pickCategory(ctx, type, str(it.category), title);
        if (!cat) return { kind: "ask", text: `${type === "EXPENSE" ? "지출" : "수입"} 카테고리를 먼저 만들어 주세요.` };
        items.push({ type, title: title || cat.name, amount, date, categoryId: cat.id, categoryName: cat.name });
      }
      if (!items.length) return { kind: "ask", text: "무엇을 기록할지 금액과 함께 알려 주세요." };
      return { kind: "record", items };
    }
    case "EDIT": {
      const targetTitle = str(json.target);
      const last = !targetTitle || targetTitle.toLowerCase() === "last" || /방금|아까|마지막|최근/.test(userText);
      const newAmount = num(json.amount);
      const amount = newAmount !== undefined && said.includes(newAmount) ? newAmount : said.length === 1 && newAmount !== undefined ? said[0] : undefined;
      const targetAmount = num(json.targetAmount);
      const change: EditChange = {};
      if (amount !== undefined) change.amount = amount;
      const title = str(json.title);
      if (title) change.title = title;
      const when = str(json.when, 30);
      if (when) {
        const d = dateIn(when, today, "past");
        if (d && d <= today) change.date = d;
      }
      const catName = str(json.category);
      if (catName) {
        const cat = ctx.categories.find((c) => c.name === catName);
        if (cat) {
          change.categoryId = cat.id;
          change.categoryName = cat.name;
        }
      }
      if (!Object.keys(change).length) return { kind: "ask", text: "무엇을 어떻게 바꿀지 알려 주세요. 예: 방금 기록한 거 15000원으로 바꿔줘" };
      const targetWhen = str(json.targetWhen, 30);
      return {
        kind: "edit",
        target: last
          ? { last: true }
          : {
              last: false,
              title: targetTitle,
              amount: targetAmount !== undefined && said.includes(targetAmount) && targetAmount !== change.amount ? targetAmount : undefined,
              date: targetWhen ? dateIn(targetWhen, today, "past") ?? undefined : undefined,
            },
        change,
      };
    }
    case "PLAN": {
      const date = dateIn(userText, today, "future") ?? (follow ? ctx.focusDate : null) ?? dateIn(str(json.when, 30) ?? "", today, "future");
      const given = num(json.amount);
      const amount = given !== undefined && said.includes(given) ? given : said.length === 1 ? said[0] : null;
      return proposePlan(ctx, date, amount, str(json.title), str(json.category));
    }
    case "PLAN_EDIT": {
      const p = ctx.pendingPlan;
      if (!p) return { kind: "ask", text: "바꿀 약속을 날짜와 함께 다시 말해 주세요." };
      const date = dateIn(str(json.when, 30) ?? userText, today, "future");
      const amount = said.length === 1 ? said[0] : undefined;
      if (!date && amount === undefined) return { kind: "ask", text: "약속 날짜나 금액을 어떻게 바꿀지 알려 주세요." };
      if (date && (date <= today || date > addDays(today, 90))) return { kind: "ask", text: "내일부터 90일 안의 날짜로 알려 주세요." };
      return { kind: "plan", draft: { ...p, date: date ?? p.date, amount: amount ?? p.amount }, amountGiven: (amount ?? p.amount) !== null };
    }
    case "BUDGET": {
      const scope = json.scope === "week" || /이번 ?주|주간/.test(userText) ? "week" : json.scope === "payday" || /월급|수입일|월급날|다음 달까지/.test(userText) ? "payday" : "today";
      return { kind: "budget", scope };
    }
    case "SIMULATE": {
      const amount = said.length ? (said.includes(num(json.amount) ?? -1) ? num(json.amount)! : said[0]) : undefined;
      if (amount === undefined) return { kind: "ask", text: "얼마를 쓰거나 모을지 금액을 알려 주세요." };
      const mode = json.kind === "save" || /저축|모으|남기|아끼/.test(userText) ? "save" : "spend";
      const date = mode === "spend" ? dateIn(str(json.when, 30) ?? userText, today, "future") ?? (/오늘|지금/.test(userText) ? today : null) : null;
      return { kind: "simulate", mode, amount, date };
    }
    case "SPENDING": {
      const p = periodIn(userText, today);
      const focusRaw = typeof json.focus === "string" ? json.focus : "";
      const focus: SpendFocus = (["total", "category", "merchant", "day", "compare", "norecord", "habit"] as const).find((f) => f === focusRaw) ?? "total";
      const catName = str(json.category);
      const cat = catName ? ctx.categories.find((c) => c.type === "EXPENSE" && c.name === catName) : undefined;
      return { kind: "spending", focus, from: p.from, to: p.to, label: p.label, categoryId: cat?.id, categoryName: cat?.name };
    }
    default:
      return { kind: "other" };
  }
}

function addDays(date: string, n: number) {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
