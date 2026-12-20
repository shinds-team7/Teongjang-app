// Step 1 of a turn: Gemini Nano turns the user's sentence into one JSON object (intent + text fields).
// The app then checks every field: amounts must appear in what the user typed (korean.ts), dates are read
// by the app, categories must be the user's own. Anything missing becomes a short question.
// The model's JSON is plain text (no experimental structured output), so it may be broken: parse defensively.
import { guessCategoryName } from "../receiptImport/guessCategory";
import { amounts, dateIn, periodIn } from "./korean";

export type Cat = { id: number; name: string; type: "EXPENSE" | "INCOME" };
export type Ctx = { today: string; categories: Cat[]; pendingPlan?: PlanDraft | null };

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
  | { kind: "budget"; scope: "today" | "week" | "payday" }
  | { kind: "simulate"; mode: "spend" | "save"; amount: number; date: string | null }
  | { kind: "spending"; focus: SpendFocus; from: string; to: string; label: string; categoryId?: number; categoryName?: string }
  | { kind: "ask"; text: string }
  | { kind: "other" };

const MAX_AMOUNT = 999_999_999_999;
const INTENTS = ["RECORD", "EDIT", "PLAN", "PLAN_EDIT", "BUDGET", "SIMULATE", "SPENDING", "OTHER"] as const;

/** System instruction for intent extraction. Short: input + output share the model's ~4,000-token limit. */
export function intentSystem(ctx: Ctx) {
  const expense = ctx.categories.filter((c) => c.type === "EXPENSE").map((c) => c.name).join(", ");
  const income = ctx.categories.filter((c) => c.type === "INCOME").map((c) => c.name).join(", ");
  const pending = ctx.pendingPlan ? `\n직전에 제안한 약속: ${ctx.pendingPlan.title}, ${ctx.pendingPlan.date}` : "";
  return `너는 가계부 앱의 입력 해석기다. 사용자의 말 한 마디를 JSON 객체 하나로만 바꾼다. 다른 글은 쓰지 않는다.
오늘: ${ctx.today}
지출 카테고리: ${expense || "없음"}
수입 카테고리: ${income || "없음"}${pending}

intent 하나를 고른다.
- RECORD: 이미 쓰거나 받은 돈을 기록. {"intent":"RECORD","items":[{"type":"EXPENSE 또는 INCOME","title":"가게나 물건 짧게","amount":숫자,"when":"말한 날짜 표현","category":"카테고리 이름"}]} 여러 건이면 items에 각각.
- EDIT: 이미 기록한 거래를 고침. {"intent":"EDIT","target":"last 또는 고칠 기록의 제목","targetAmount":숫자,"targetWhen":"날짜 표현","amount":새 금액,"title":"새 제목","category":"새 카테고리","when":"새 날짜"}
- PLAN: 앞으로의 약속·일정. {"intent":"PLAN","title":"짧게","when":"날짜 표현","amount":말했을 때만,"category":"지출 카테고리"}
- PLAN_EDIT: 직전에 제안한 약속의 날짜·금액을 바꿈. {"intent":"PLAN_EDIT","when":"새 날짜","amount":새 금액}
- BUDGET: 쓸 수 있는 돈. {"intent":"BUDGET","scope":"today 또는 week 또는 payday"}
- SIMULATE: 돈을 더 쓰거나 저축을 늘리면 예산이 어떻게 되는지. {"intent":"SIMULATE","kind":"spend 또는 save","amount":숫자,"when":"날짜 표현"}
- SPENDING: 지출 합계·카테고리·가게·날짜·지난 기간 비교·기록 없는 날·소비 습관. {"intent":"SPENDING","focus":"total, category, merchant, day, compare, norecord, habit 중 하나","category":"물어본 카테고리"}
- OTHER: 그 밖의 말.
규칙: 금액은 사용자가 말한 값만 원 단위 숫자로(1.2만 → 12000). 말하지 않은 값은 넣지 않는다. 카테고리는 위 목록 이름만 쓴다. 술자리는 '여가'가 있으면 여가.`;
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

const SALARY = /월급|급여|보너스|상여|용돈|알바비|환급|환불|이자|배당|들어왔|받았|입금/;

/** Turns the parsed JSON into an action the app can run, using only what the user actually said. */
export function resolve(json: Record<string, unknown> | null, userText: string, ctx: Ctx): Action {
  const intent = INTENTS.find((i) => i === (typeof json?.intent === "string" ? json.intent.toUpperCase() : ""));
  if (!json || !intent) return { kind: "ask", text: "잘 이해하지 못했어요. 조금 다르게 말해 주세요." };
  const said = amounts(userText).map((a) => a.amount);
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
      const date = dateIn(str(json.when, 30) ?? "", today, "future") ?? dateIn(userText, today, "future");
      if (!date || date <= today) return { kind: "ask", text: "약속 날짜를 알려 주세요. 예: 다음 주 금요일" };
      if (date > addDays(today, 90)) return { kind: "ask", text: "예정 지출은 내일부터 90일 안의 날짜로 등록할 수 있어요." };
      const title = str(json.title) ?? "약속";
      const cat = pickCategory(ctx, "EXPENSE", str(json.category), title);
      if (!cat) return { kind: "ask", text: "지출 카테고리를 먼저 만들어 주세요." };
      const given = num(json.amount);
      const amount = given !== undefined && said.includes(given) ? given : said.length === 1 ? said[0] : null;
      return { kind: "plan", draft: { title, date, amount, categoryId: cat.id, categoryName: cat.name }, amountGiven: amount !== null };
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
