// Step 2 of a turn: run the allowed ledger query for the action and build what the screen shows.
// Every number on a card and in `text` comes from the on-device ledger (src/local). `text` is always shown.
// Gemini Nano may only add a short comment without numbers (narrate.ts); `direction` lets the app reject a
// comment that says the opposite (e.g. "덜 썼어요" when the user spent more).
import { dayIndex } from "@/local/budget";
import type { Ledger } from "@/local/ledger";
import * as q from "@/local/mate";
import type { Store } from "@/local/store";
import { won } from "@/utils/format";
import type { MateId } from "../chatbot/model";
import type { Today } from "../types";
import { addDays, previousPeriod } from "./korean";
import type { Action, EditChange, PlanDraft, RecordDraft } from "./intent";

export type Run = <T>(query: (s: Store, ledger: Ledger) => T) => Promise<T>;
export type Data = { run: Run; today: () => Promise<Today | null> };

export type Row = { label: string; value: string; sub?: string };
export type Card =
  | { kind: "budget" }
  | { kind: "rows"; title: string; rows: Row[]; note?: string }
  | { kind: "change"; title: string; rows: { label: string; before: number; after: number }[]; note?: string }
  | { kind: "records"; items: RecordDraft[] }
  | { kind: "edit"; candidates: q.TxRef[]; change: EditChange }
  | { kind: "plan"; draft: PlanDraft; basis?: string }
  | { kind: "setup" };

/** room: money left · over: over budget/short · more/less: spent more/less than before */
export type Direction = "room" | "over" | "more" | "less";

export type Answer = {
  /** Shown as is when the model is not asked to re-word it (proposals, questions). */
  text: string;
  /** Plain facts with exact numbers. When set, Nano may add a comment based on these (never repeating numbers). */
  facts?: string[];
  /** What the facts say, so a comment saying the opposite is dropped. */
  direction?: Direction;
  card?: Card;
};

const pct = (part: number, total: number) => (total > 0 ? Math.floor((part * 100) / total) : 0);
const W = (n: number) => `${won(n)}원`;
const WEEK = "일월화수목금토";
const dayName = (date: string) => WEEK[new Date(date + "T00:00:00Z").getUTCDay()];
const jong = (word: string) => {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  return code >= 0 && code <= 11171 && code % 28 !== 0;
};
/** 은/는 */
const topic = (word: string) => word + (jong(word) ? "은" : "는");
/** 이에요/예요 */
const ida = (word: string) => word + (jong(word) || !/[가-힣]$/.test(word) ? "이에요" : "예요");
const md = (date: string) => `${+date.slice(5, 7)}월 ${+date.slice(8, 10)}일`;

// Choose the wording only after the ledger has supplied the amounts.
type Say = (analyst: string, friend: string, coach: string) => string;
export async function answer(action: Action, data: Data, todayDate: string, mate: MateId = "ANALYST"): Promise<Answer> {
  const say: Say = (analyst, friend, coach) => mate === "FRIEND" ? friend : mate === "COACH" ? coach : analyst;
  switch (action.kind) {
    case "ask":
      if (action.choice === "budgetOrTotal") return { text: say(action.text,
        "예산이랑 총지출, 뭐부터 같이 볼까? 궁금한 기간도 알려 줘.",
        "하나씩 보자. 예산 먼저, 아니면 총지출 먼저? 기간도 골라 줘.") };
      if (action.offer === "category") return { text: say(action.text,
        "이번 달 좀 빠듯하게 느껴지지? 큰 지출부터 같이 볼까?",
        "빠듯할 땐 큰 지출부터 보자. 이번 달 항목별로 볼까?") };
      if (action.offer === "today") return { text: say(action.text,
        "돈 걱정에 고민이 많구나. 일단 오늘 예산부터 같이 볼까?",
        "고민이 되고 걱정될 땐 오늘 예산부터 보자. 보여 줄까?") };
      return { text: action.text };
    case "other":
      if (action.social === "hello") return { text: say(
        "안녕하세요. 러시안 블루 루카예요. 예산과 지출 기록을 함께 살펴드릴게요.",
        "안녕! 난 랙돌 모리야. 돈 얘기가 좀 어렵게 느껴져도 괜찮아. 같이 풀어 보자.",
        "난 벵갈 탄이야. 살까 말까 고민될 땐 가격부터 알려 줘. 오늘 예산이랑 비교해 줄게.") };
      if (action.social === "thanks") return { text: say("도움이 됐다니 기뻐요.", "나도 같이 얘기해서 좋았어!", "좋아, 다음에도 같이 확인하자.") };
      return { text: say("예산이나 지출 기록을 확인해 드릴게요. 어떤 게 궁금하세요?",
        "돈 얘기라면 같이 고민해 볼게. 사고 싶은 게 있어?", "예산 확인, 지출 기록, 소비 비교 중에 뭐부터 할까?") };
    case "record": {
      const n = action.items.length;
      return { text: n > 1
        ? say(`${n}건으로 나눠 봤어요. 확인하고 기록해 주세요.`, `${n}건으로 나눠 봤어. 하나씩 확인해 볼까?`, `${n}건이야. 맞는 것만 골라서 기록해.`)
        : say("이렇게 기록할까요?", "이렇게 적으면 될까?", "금액이랑 날짜, 이대로 맞아?"), card: { kind: "records", items: action.items } };
    }
    case "edit":
      return edit(action, data, todayDate, say);
    case "plan":
      return plan(action.draft, action.amountGiven, data, todayDate, say);
    case "datedBudget": {
      const t = await data.today();
      if (!t) return setup(say);
      const date = action.date;
      if (date >= t.nextPayday) return { text: md(date) + (date === t.nextPayday ? "은 다음 수입일이라" : "은 다음 수입일 이후라") + " 아직 예산을 알 수 없어요. " + md(t.nextPayday) + "에 다시 확인해 주세요." };
      const base = t.dayBudgets[dayIndex(date)];
      const planned = t.dayPlans.find(p => p.date === date);
      const amount = W(planned?.budget ?? base);
      const detail = planned
        ? `예정 지출 ${W(planned.planned)}을 제외한 기본 몫은 ${W(base)}` + say("이에요.", "이야.", "이야.")
        : say("이미 잡아 둔 예정 지출은 없어요.", "그날 잡아 둔 예정 지출은 없어.", "예정 지출은 없어.");
      return {
        text: say(`${md(date)} 하루 예산은 ${amount}이에요. `, `${md(date)}엔 ${amount}까지 쓸 수 있어. `, `${md(date)} 한도는 ${amount}. `) + detail +
          (t.shortage > 0 ? say(" 수입일까지 생활비가 부족해요.", " 수입일까지 생활비가 모자라.", " 수입일까지 생활비가 부족해.") : "") +
          say(" 입력한 잔액·기록 기준 추정이에요.", " 입력한 잔액과 기록으로 추정한 금액이야.", " 입력한 잔액과 기록 기준 추정이야."),
      };
    }
    case "budget":
      return budget(action.scope, data, say);
    case "simulate":
      return simulate(action, data, todayDate, say);
    case "spending":
      return spending(action, data, say);
  }
}

async function edit(action: Extract<Action, { kind: "edit" }>, data: Data, today: string, say: Say): Promise<Answer> {
  const t = action.target;
  const candidates = await data.run((s) => {
    if (t.last) {
      const last = q.lastEntered(s);
      return last ? [last] : [];
    }
    return q.findTransactions(s, today, { title: t.title, amount: t.amount, date: t.date });
  });
  if (!candidates.length) return { text: say("고칠 기록을 찾지 못했어요. 날짜·금액·제목을 함께 알려 주세요.", "기록이 안 보이네. 날짜랑 금액, 제목을 알려 줄래?", "일치하는 기록이 없어. 날짜, 금액, 제목을 확인해 줘.") };
  if (candidates.length > 1) return { text: say("어떤 기록을 고칠까요?",
        "어느 기록을 바꾸고 싶어?", "바꿀 기록 하나만 골라 줘."), card: { kind: "edit", candidates, change: action.change } };
  return { text: say("이렇게 고칠까요?",
        "이렇게 바꿔도 될까?", "바꿀 내용부터 확인해 줘."), card: { kind: "edit", candidates, change: action.change } };
}

async function plan(draft: PlanDraft, given: boolean, data: Data, today: string, say: Say): Promise<Answer> {
  if (given) return { text: say(`${md(draft.date)} ${draft.title}, 예정 지출로 등록할까요?`,
        `${md(draft.date)} ${draft.title}, 미리 잡아 둘까?`, `${md(draft.date)} ${draft.title}. 예정 지출로 넣을까?`), card: { kind: "plan", draft } };
  const est = await data.run((s) => q.estimate(s, draft.categoryId, today));
  if (!est) {
    return {
      text: say(`${draft.categoryName} 기록이 적어서 금액을 예상하기 어려워요. 얼마 정도 쓸 것 같아요?`,
        `${draft.categoryName} 기록이 적어서 예상하긴 어려워. 얼마쯤 쓸 것 같아?`,
        `${draft.categoryName} 기록이 부족해. 예상 금액을 직접 알려 줘.`),
      card: { kind: "plan", draft: { ...draft, amount: null } },
    };
  }
  const basis = `최근 ${est.days}일 ${draft.categoryName} 지출이 있던 ${est.samples}일의 가운데 값`;
  return {
    text: say(`비슷한 기록으로 보면 약 ${W(est.amount)} 예상돼요. 예상 금액이라 고칠 수 있어요.`,
      `비슷한 기록을 보니 ${W(est.amount)} 정도야. 생각한 금액이 다르면 바꿔 줘.`,
      `기록 기준 예상액은 ${W(est.amount)}. 다르면 바로 고쳐 줘.`),
    card: { kind: "plan", draft: { ...draft, amount: est.amount }, basis },
  };
}

async function budget(scope: "today" | "week" | "payday", data: Data, say: Say): Promise<Answer> {
  const t = await data.today();
  if (!t) return setup(say);
  if (scope === "week") {
    return {
      text: say(`이번 주 쓸 수 있는 돈은 ${W(t.weekAvailable)}이에요.`,
        `이번 주엔 ${W(t.weekAvailable)}까지 쓸 수 있어.`, `이번 주 남은 한도는 ${W(t.weekAvailable)}이야.`),
      facts: [`이번 주 쓸 수 있는 돈 ${W(t.weekAvailable)}`, `이번 주 쓴 돈 ${W(t.weekSpent)}`, `이번 주 남은 날 ${t.weekDaysLeft}일`],
      direction: t.weekAvailable > 0 ? "room" : "over",
      card: { kind: "budget" },
    };
  }
  if (scope === "payday") {
    return {
      text: say(`다음 수입일까지 ${t.daysLeft}일, 남은 생활비는 ${W(Math.max(0, t.remaining))}이에요.`,
        `다음 수입일까지 ${t.daysLeft}일 남았어. 쓸 수 있는 생활비는 ${W(Math.max(0, t.remaining))}이야.`, `남은 생활비는 ${W(Math.max(0, t.remaining))}. 다음 수입일까지 ${t.daysLeft}일이야.`),
      facts: [
        `다음 수입일 ${md(t.nextPayday)}`,
        `남은 날 ${t.daysLeft}일`,
        t.remaining < 0 ? `생활비 부족 ${W(-t.remaining)}` : `남은 생활비 ${W(t.remaining)}`,
        `오늘 하루 예산 ${W(t.dailyBudget)}`,
      ],
      // Nothing left (0원) is not room: Nano otherwise calls an empty balance "잘 관리되고 있어요".
      direction: t.remaining > 0 ? "room" : "over",
      card: { kind: "budget" },
    };
  }
  if (t.todayAvailable === 0) {
    return { text: say("오늘 쓸 수 있는 돈은 0원이에요.",
        "오늘 남은 예산은 0원이야. 내일 예산도 같이 볼 수 있어.", "오늘 남은 예산은 0원. 추가 지출은 한 번 더 생각하자."), card: { kind: "budget" } };
  }
  return {
    text: t.todayAvailable >= 0 ? say(`오늘은 ${W(t.todayAvailable)}까지 쓸 수 있어요.`,
        `오늘은 ${W(t.todayAvailable)}까지 쓸 수 있어. 고민 중인 게 있으면 가격을 알려 줘.`, `오늘 남은 한도는 ${W(t.todayAvailable)}이야.`) : say(`오늘 예산을 ${W(-t.todayAvailable)} 넘었어요.`,
        `오늘 예산을 ${W(-t.todayAvailable)} 넘었어. 어디에 썼는지 같이 살펴보자.`, `오늘 예산을 ${W(-t.todayAvailable)} 넘었어. 다음 결제 전에 한 번 더 확인하자.`),
    facts: [
      t.todayAvailable >= 0 ? `오늘 쓸 수 있는 돈 ${W(t.todayAvailable)}` : `오늘 예산 초과 ${W(-t.todayAvailable)}`,
      `오늘 하루 예산 ${W(t.dailyBudget)}`,
      `오늘 쓴 돈 ${W(t.todaySpent)}`,
    ],
    direction: t.todayAvailable >= 0 ? "room" : "over",
    card: { kind: "budget" },
  };
}

const setup = (say: Say): Answer => ({ text: say("예산을 먼저 설정하면 쓸 수 있는 돈을 알려 드릴 수 있어요.", "먼저 예산을 설정해 볼까? 그럼 같이 계산할 수 있어.", "예산 설정부터 하자. 그래야 쓸 수 있는 돈이 나와."), card: { kind: "setup" } });

async function simulate(a: Extract<Action, { kind: "simulate" }>, data: Data, today: string, say: Say): Promise<Answer> {
  const t = await data.today();
  if (!t) return setup(say);
  const note = "입력한 잔액·기록 기준 추정이에요. 실제 기록은 바뀌지 않아요.";
  if (a.mode === "save") {
    const after = await data.run((_, ledger) => ledger.simulate({ extraProtected: a.amount }));
    return {
      text: say(`수입일까지 ${W(a.amount)}을 더 남기면 하루 예산은 ${W(after.dailyBudget)}이에요.`,
        `${W(a.amount)}을 더 모으면 하루에 ${W(after.dailyBudget)}씩 쓸 수 있어.`, `${W(a.amount)}을 더 남길 때의 하루 예산은 ${W(after.dailyBudget)}이야.`),
      facts: [`더 남길 돈 ${W(a.amount)}`, `오늘 하루 예산 ${W(t.dailyBudget)} → ${W(after.dailyBudget)}`, `남은 생활비 ${W(t.remaining)} → ${W(after.remaining)}`],
      card: {
        kind: "change",
        title: `${W(a.amount)} 더 남기면`,
        rows: [
          { label: "오늘 하루 예산", before: t.dailyBudget, after: after.dailyBudget },
          { label: "수입일까지 남은 생활비", before: t.remaining, after: after.remaining },
        ],
        note,
      },
    };
  }
  const date = a.date ?? today;
  if (date >= t.nextPayday) {
    return { text: `${md(date)}은 ${date === t.nextPayday ? "다음 수입일이라" : `다음 수입일(${md(t.nextPayday)}) 이후라`} 이번 예산에는 들어가지 않아요.` };
  }
  if (date === today) {
    // Spend X now as a real expense, then compute tomorrow with the same engine before and after: today's
    // spending is then in the past, so tomorrow shares (remaining - X) over the days left (policies §2).
    const tomorrow = addDays(today, 1);
    const hasTomorrow = tomorrow < t.nextPayday;
    const [now, base, next] = await data.run((_, ledger) => [
      ledger.simulate({ spendNow: a.amount }),
      hasTomorrow ? ledger.simulate({ on: tomorrow }) : null,
      hasTomorrow ? ledger.simulate({ spendNow: a.amount, on: tomorrow }) : null,
    ]);
    const rows = [{ label: "오늘 쓸 수 있는 돈", before: t.todayAvailable, after: now.todayAvailable }];
    const facts = [`쓸 금액 ${W(a.amount)}`, `오늘 쓸 수 있는 돈 ${W(t.todayAvailable)} → ${W(now.todayAvailable)}`];
    if (base && next) {
      rows.push({ label: "내일 하루 예산", before: base.dailyBudget, after: next.dailyBudget });
      facts.push(`내일 하루 예산 ${W(base.dailyBudget)} → ${W(next.dailyBudget)}`);
    }
    if (now.todayAvailable < 0) facts.push(`오늘 예산 초과 ${W(-now.todayAvailable)}`);
    return {
      text: now.todayAvailable > 0 ? say(`쓰고 나도 오늘 ${W(now.todayAvailable)}이 남아요.`,
        `응, 오늘 예산 안에 들어와! 쓰고 나면 ${W(now.todayAvailable)}이 남아.`, `예산 안이야. 결제 후 남는 돈은 ${W(now.todayAvailable)}.`)
        : now.todayAvailable === 0 ? say("오늘 쓸 수 있는 금액을 딱 맞게 쓰게 돼요. 남는 금액은 0원이에요.",
        "딱 맞아! 그러면 오늘 남는 돈은 0원이야.", "오늘 한도에 딱 맞아. 남는 돈은 0원.")
        : say(`오늘 예산보다 ${W(-now.todayAvailable)} 더 쓰게 돼요.`,
        `그러면 오늘 예산보다 ${W(-now.todayAvailable)} 더 쓰게 돼. 금액을 조금 낮춰 볼까?`, `오늘 예산보다 ${W(-now.todayAvailable)} 더 쓰게 돼. 줄일 수 있는지 먼저 보자.`),
      facts: now.todayAvailable === 0 ? undefined : facts,
      direction: now.todayAvailable === 0 ? undefined : now.todayAvailable > 0 ? "room" : "over",
      card: { kind: "change", title: `오늘 ${W(a.amount)} 쓰면`, rows, note },
    };
  }
  const after = await data.run((_, ledger) => ledger.preview(date, a.amount));
  const day = after.dayPlans.find((p) => p.date === date);
  const rows = [{ label: "오늘 하루 예산", before: t.dailyBudget, after: after.dailyBudget }];
  const facts = [`${md(date)} 쓸 금액 ${W(a.amount)}`, `오늘 하루 예산 ${W(t.dailyBudget)} → ${W(after.dailyBudget)}`];
  if (after.shortage > t.shortage) facts.push(`수입일까지 생활비 부족 ${W(after.shortage)}`);
  return {
    text: say(
      `${md(date)}에 ${W(a.amount)}을 쓰면 오늘 하루 예산은 ${W(after.dailyBudget)}이 돼요.`,
      `${md(date)}에 ${W(a.amount)}을 쓴다고 해 볼게. 그럼 오늘 예산은 ${W(after.dailyBudget)}이야.`,
      `오늘 예산은 ${W(after.dailyBudget)}이 돼. ${md(date)}에 ${W(a.amount)}을 쓸 경우야.`,
    ) + (after.shortage > 0 ? ` 수입일까지 생활비가 ${W(after.shortage)}` + say(" 부족해요.", " 모자라.", " 부족해.")
      : a.amount > t.dayBudgets[dayIndex(date)] ? say(" 그날 기본 몫을 넘어 다른 날 쓸 돈도 줄어요.", " 다른 날 쓸 돈도 조금 줄어.", " 그날 몫을 넘어서 다른 날 예산도 줄어.") : ""),
    facts,
    direction: after.shortage > 0 ? "over" : undefined,
    card: {
      kind: "change",
      title: `${md(date)}(${dayName(date)}) ${W(a.amount)} 쓰면`,
      rows,
      note: day ? `${note} 예정 지출로 등록하면 그날 하루 예산은 ${W(day.budget)}이에요.` : note,
    },
  };
}

async function spending(a: Extract<Action, { kind: "spending" }>, data: Data, say: Say): Promise<Answer> {
  const p = { from: a.from, to: a.to };
  const label = a.label;
  const empty = (category = "") => say(`${label} ${category}지출 기록이 없어요.`,
    `${label} ${category}지출 기록이 없네. 빠뜨린 게 없는지 같이 살펴보자.`,
    `${label} ${category}지출 기록이 없어. 실제로 안 쓴 건지는 알 수 없어.`);
  if (a.focus === "merchant") {
    const top = await data.run((s) => q.merchants(s, p, 3, a.order));
    if (!top.length) return { text: empty() };
    return {
      text: a.order === "amount"
        ? say(`${label} 가장 많이 쓴 곳은 ${top[0].title}(${W(top[0].amount)})이에요.`,
            `${label}엔 ${top[0].title}에서 제일 많이 썼어. 총 ${W(top[0].amount)}이야.`,
            `${top[0].title}에서 ${W(top[0].amount)}. ${label} 가장 많이 쓴 곳이야.`)
        : say(`${label} 가장 자주 결제한 곳은 ${ida(top[0].title)}.`,
            `${label}엔 ${top[0].title}에서 제일 자주 결제했어.`,
            `${label} 결제 횟수가 가장 많은 곳은 ${top[0].title}.`),
      facts: top.map((m) => `${m.title} ${m.count}번 ${W(m.amount)}`),
      card: { kind: "rows", title: `${label} ${a.order === "amount" ? "지출 금액 순" : "자주 결제한 곳"}`, rows: top.map((m) => ({ label: m.title, value: W(m.amount), sub: `${m.count}번` })) },
    };
  }
  if (a.focus === "day" || a.focus === "norecord") {
    const d = await data.run((s) => q.days(s, p));
    if (a.focus === "norecord") {
      const noSpend = d.noRecord + d.recordedNoExpense;
      const facts = [`${label} ${d.days}일 중 지출 기록이 없는 날 ${noSpend}일(실제로 안 쓴 날인지는 모름)`];
      return {
        text: say(`${label}에는 지출 기록이 없는 날이 ${noSpend}일이에요.`,
          `${label}엔 지출 기록이 없는 날이 ${noSpend}일이야.`, `${label} 지출 기록이 없는 날은 ${noSpend}일. 빠진 기록이 있는지도 확인하자.`),
        facts,
        card: { kind: "rows", title: `${label} 기록`, rows: [{ label: "지출 기록이 없는 날", value: `${noSpend}일` }, { label: "지출 기록이 있는 날", value: `${d.spent.length}일` }] },
      };
    }
    if (!d.spent.length) return { text: empty() };
    const top = d.spent.slice(0, 3);
    return {
      text: say(`${label} 가장 많이 쓴 날은 ${md(top[0].date)}이에요.`,
        `${label}엔 ${md(top[0].date)}에 제일 많이 썼어.`, `${md(top[0].date)}부터 보자. ${label} 지출이 가장 컸던 날이야.`),
      facts: top.map((x) => `${md(x.date)}(${dayName(x.date)}) ${W(x.amount)}`),
      card: { kind: "rows", title: `${label} 많이 쓴 날`, rows: top.map((x) => ({ label: `${md(x.date)}(${dayName(x.date)})`, value: W(x.amount) })) },
    };
  }
  const prevP = previousPeriod(p);
  const [cur, prev] = await data.run((s) => [
    q.spending(s, p, { categoryId: a.categoryId }),
    q.spending(s, prevP, { categoryId: a.categoryId }),
  ]);
  const what = a.categoryName ? `${a.categoryName} ` : "";
  if (!cur.count && a.focus !== "compare") return { text: empty(what) };
  const diff = cur.total - prev.total;
  if (a.focus === "compare" && (!cur.count || !prev.count)) {
    const missing = !cur.count ? label : "직전 같은 기간";
    return { text: missing + "에 " + what + "지출 기록이 없어" + say(" 비교하기 어려워요.", "서 비교하긴 어려워.", ". 이 기간은 비교할 수 없어.") };
  }
  const diffText = prev.count ? (diff === 0 ? "같은 금액을 썼어요" : diff > 0 ? `${W(diff)} 더 썼어요` : `${W(-diff)} 덜 썼어요`) : "";
  const prevLabel = `직전 같은 기간(${md(prevP.from)}~${md(prevP.to)})`;
  if (a.focus === "habit") return habit(cur, prev, prevLabel, label, data, p, say);
  const facts = [`${label} ${what}지출 ${W(cur.total)}(${cur.count}건, 고정지출 자동 기록 제외)`];
  if (!a.categoryName) cur.byCategory.slice(0, 3).forEach((c) => facts.push(`${c.name} ${W(c.amount)} ${pct(c.amount, cur.total)}%`));
  if (prev.count) facts.push(`${prevLabel} ${W(prev.total)}, ${diffText}`);
  const rows: Row[] = a.categoryName
    ? [{ label: `${label} ${a.categoryName}`, value: W(cur.total), sub: `${cur.count}건` }]
    : cur.byCategory.slice(0, 3).map((c) => ({ label: c.name, value: W(c.amount), sub: `${pct(c.amount, cur.total)}%` }));
  if (prev.count) rows.push({ label: "직전 같은 기간", value: W(prev.total), sub: diffText });
  const first = a.focus === "total" || a.categoryName || !cur.byCategory.length
    ? say(`${label} ${what}지출은 ${W(cur.total)}이에요.`,
        `${label} ${what}지출을 합쳐 보니 ${W(cur.total)}이야.`, `${label} ${what}지출 합계는 ${W(cur.total)}.`)
    : say(`${topic(label)} ${cur.byCategory[0].name} 지출이 가장 많아요.`,
        `${topic(label)} ${cur.byCategory[0].name}에 제일 많이 썼어.`, `${topic(label)} ${cur.byCategory[0].name}부터 보자. 지출이 가장 큰 항목이야.`);
  return {
    text: a.focus === "compare" && prev.count ? say(
      `${topic(label)} 직전 같은 기간보다 ${diffText}.`,
      `${topic(label)} 직전 같은 기간과 비교해 보니 ${diff === 0 ? "쓴 돈이 똑같아" : W(Math.abs(diff)) + (diff > 0 ? " 더 썼어" : " 덜 썼어")}.`,
      `직전 같은 기간 대비 ${label} 지출은 ${diff === 0 ? "변화 없어" : W(Math.abs(diff)) + (diff > 0 ? " 늘었어" : " 줄었어")}.`,
    ) : first,
    facts,
    direction: prev.count && diff !== 0 ? (diff > 0 ? "more" : "less") : undefined,
    card: { kind: "rows", title: `${label} ${what}지출 ${W(cur.total)}`, rows, note: "고정지출 자동 기록 제외" },
  };
}

/** 절약 피드백: only from the user's own records; too little data → say so. */
async function habit(cur: q.Spending, prev: q.Spending, prevLabel: string, label: string, data: Data, p: q.Period, say: Say): Promise<Answer> {
  if (cur.count < 5 || !prev.count) {
    return { text: say("아직 기록이 적어서 소비 습관을 말하기 어려워요. 기록이 더 쌓이면 지난 기간과 비교해 드릴게요.", "지금 기록만으론 습관을 알기 어려워. 조금 더 쌓이면 같이 보자.", "아직 습관을 판단할 기록이 부족해. 지출부터 더 기록해 보자.") };
  }
  const prevBy = new Map(prev.byCategory.map((c) => [c.categoryId, c.amount]));
  const rise = cur.byCategory
    .map((c) => ({ ...c, delta: c.amount - (prevBy.get(c.categoryId) ?? 0) }))
    .sort((x, y) => y.delta - x.delta)[0];
  const top = await data.run((s) => q.merchants(s, p, 1));
  const facts = [`${label} 지출 ${W(cur.total)}`, `${prevLabel} ${W(prev.total)}`];
  const rows: Row[] = [{ label: `${label} 지출`, value: W(cur.total) }, { label: "직전 같은 기간", value: W(prev.total) }];
  if (rise && rise.delta > 0) {
    const avg = Math.floor(rise.amount / rise.count);
    facts.push(`가장 많이 늘어난 곳 ${rise.name} ${W(rise.delta)} 증가`, `${rise.name} 한 번에 평균 ${W(avg)}(${rise.count}건)`, `${rise.name} 주 1번 줄이면 한 달 약 ${W(avg * 4)}`);
    rows.push({ label: `${rise.name} 늘어난 금액`, value: W(rise.delta), sub: `평균 ${W(avg)}` });
  }
  if (top[0]) facts.push(`자주 결제한 곳 ${top[0].title} ${top[0].count}번`);
  return {
    text: rise && rise.delta > 0
      ? say(`직전 같은 기간보다 ${rise.name}에 ${W(rise.delta)} 더 썼어요.`,
          `${rise.name}에 직전 같은 기간보다 ${W(rise.delta)} 더 썼어.`,
          `${rise.name}부터 살펴보자. 직전 같은 기간보다 ${W(rise.delta)} 늘었어.`)
      : say("직전 같은 기간보다 늘어난 카테고리는 없어요.", "직전 같은 기간보다 더 쓴 항목은 없네.", "직전 같은 기간보다 늘어난 항목은 없어."),
    facts,
    direction: cur.total > prev.total ? "more" : cur.total < prev.total ? "less" : undefined,
    card: { kind: "rows", title: "소비 습관", rows, note: "입력한 기록 기준이에요" },
  };
}
