// Step 2 of a turn: run the allowed ledger query for the action and build what the screen shows.
// Every number on a card and in `text` comes from the on-device ledger (src/local). `text` is always shown.
// Gemini Nano may only add a short comment without numbers (narrate.ts); `direction` lets the app reject a
// comment that says the opposite (e.g. "덜 썼어요" when the user spent more).
import { dayIndex } from "@/local/budget";
import type { Ledger } from "@/local/ledger";
import * as q from "@/local/mate";
import type { Store } from "@/local/store";
import { won } from "@/utils/format";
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

export async function answer(action: Action, data: Data, todayDate: string): Promise<Answer> {
  switch (action.kind) {
    case "ask":
      return { text: action.text };
    case "other":
      return { text: "가계부 이야기를 도와드릴게요. 지출 기록, 오늘 쓸 수 있는 돈, 소비 분석, 약속 예정 지출을 말해 보세요." };
    case "record": {
      const n = action.items.length;
      return { text: n > 1 ? `${n}건으로 나눠 봤어요. 확인하고 기록해 주세요.` : "이렇게 기록할까요?", card: { kind: "records", items: action.items } };
    }
    case "edit":
      return edit(action, data, todayDate);
    case "plan":
      return plan(action.draft, action.amountGiven, data, todayDate);
    case "datedBudget": {
      const t = await data.today();
      if (!t) return setup();
      const date = action.date;
      if (date >= t.nextPayday) return { text: md(date) + (date === t.nextPayday ? "은 다음 수입일이라" : "은 다음 수입일 이후라") + " 아직 예산을 알 수 없어요. " + md(t.nextPayday) + "에 다시 확인해 주세요." };
      const base = t.dayBudgets[dayIndex(date)];
      const planned = t.dayPlans.find(p => p.date === date);
      const detail = planned ? "예정 지출 " + W(planned.planned) + "을 제외한 기본 몫은 " + W(base) + "이에요." : "이미 잡아 둔 예정 지출은 없어요.";
      return {
        text: md(date) + " 하루 예산은 " + W(planned?.budget ?? base) + "이에요. " + detail +
          (t.shortage > 0 ? " 수입일까지 생활비가 부족해요." : "") + " 입력한 잔액·기록 기준 추정이에요.",
      };
    }
    case "budget":
      return budget(action.scope, data);
    case "simulate":
      return simulate(action, data, todayDate);
    case "spending":
      return spending(action, data, todayDate);
  }
}

async function edit(action: Extract<Action, { kind: "edit" }>, data: Data, today: string): Promise<Answer> {
  const t = action.target;
  const candidates = await data.run((s) => {
    if (t.last) {
      const last = q.lastEntered(s);
      return last ? [last] : [];
    }
    return q.findTransactions(s, today, { title: t.title, amount: t.amount, date: t.date });
  });
  if (!candidates.length) return { text: "고칠 기록을 찾지 못했어요. 날짜·금액·제목을 함께 알려 주세요." };
  if (candidates.length > 1) return { text: "어떤 기록을 고칠까요?", card: { kind: "edit", candidates, change: action.change } };
  return { text: "이렇게 고칠까요?", card: { kind: "edit", candidates, change: action.change } };
}

async function plan(draft: PlanDraft, given: boolean, data: Data, today: string): Promise<Answer> {
  if (given) return { text: `${md(draft.date)} ${draft.title}, 예정 지출로 등록할까요?`, card: { kind: "plan", draft } };
  const est = await data.run((s) => q.estimate(s, draft.categoryId, today));
  if (!est) {
    return {
      text: `${draft.categoryName} 기록이 적어서 금액을 예상하기 어려워요. 얼마 정도 쓸 것 같아요?`,
      card: { kind: "plan", draft: { ...draft, amount: null } },
    };
  }
  const basis = `최근 ${est.days}일 ${draft.categoryName} 지출이 있던 ${est.samples}일의 가운데 값`;
  return {
    text: `비슷한 기록으로 보면 약 ${W(est.amount)} 예상돼요. 예상 금액이라 고칠 수 있어요.`,
    card: { kind: "plan", draft: { ...draft, amount: est.amount }, basis },
  };
}

async function budget(scope: "today" | "week" | "payday", data: Data): Promise<Answer> {
  const t = await data.today();
  if (!t) return setup();
  if (scope === "week") {
    return {
      text: `이번 주 쓸 수 있는 돈은 ${W(t.weekAvailable)}이에요.`,
      facts: [`이번 주 쓸 수 있는 돈 ${W(t.weekAvailable)}`, `이번 주 쓴 돈 ${W(t.weekSpent)}`, `이번 주 남은 날 ${t.weekDaysLeft}일`],
      direction: t.weekAvailable > 0 ? "room" : "over",
      card: { kind: "budget" },
    };
  }
  if (scope === "payday") {
    return {
      text: `다음 수입일까지 ${t.daysLeft}일, 남은 생활비는 ${W(Math.max(0, t.remaining))}이에요.`,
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
    return { text: "오늘 쓸 수 있는 돈은 0원이에요.", card: { kind: "budget" } };
  }
  return {
    text: t.todayAvailable >= 0 ? `오늘은 ${W(t.todayAvailable)}까지 쓸 수 있어요.` : `오늘 예산을 ${W(-t.todayAvailable)} 넘었어요.`,
    facts: [
      t.todayAvailable >= 0 ? `오늘 쓸 수 있는 돈 ${W(t.todayAvailable)}` : `오늘 예산 초과 ${W(-t.todayAvailable)}`,
      `오늘 하루 예산 ${W(t.dailyBudget)}`,
      `오늘 쓴 돈 ${W(t.todaySpent)}`,
    ],
    direction: t.todayAvailable >= 0 ? "room" : "over",
    card: { kind: "budget" },
  };
}

const setup = (): Answer => ({ text: "예산을 먼저 설정하면 쓸 수 있는 돈을 알려 드릴 수 있어요.", card: { kind: "setup" } });

async function simulate(a: Extract<Action, { kind: "simulate" }>, data: Data, today: string): Promise<Answer> {
  const t = await data.today();
  if (!t) return setup();
  const note = "입력한 잔액·기록 기준 추정이에요. 실제 기록은 바뀌지 않아요.";
  if (a.mode === "save") {
    const after = await data.run((_, ledger) => ledger.simulate({ extraProtected: a.amount }));
    return {
      text: `수입일까지 ${W(a.amount)}을 더 남기면 하루 예산은 ${W(after.dailyBudget)}이에요.`,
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
      text: now.todayAvailable > 0 ? `쓰고 나도 오늘 ${W(now.todayAvailable)}이 남아요.`
        : now.todayAvailable === 0 ? "오늘 쓸 수 있는 금액을 딱 맞게 쓰게 돼요. 남는 금액은 0원이에요."
        : `오늘 예산보다 ${W(-now.todayAvailable)} 더 쓰게 돼요.`,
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
    text: `${md(date)}에 ${W(a.amount)}을 쓰면 오늘 하루 예산은 ${W(after.dailyBudget)}이 돼요.` +
      (after.shortage > 0 ? ` 수입일까지 생활비가 ${W(after.shortage)} 부족해요.` : a.amount > t.dayBudgets[dayIndex(date)] ? " 그날 기본 몫을 넘어 다른 날 쓸 돈도 줄어요." : ""),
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

async function spending(a: Extract<Action, { kind: "spending" }>, data: Data, today: string): Promise<Answer> {
  const p = { from: a.from, to: a.to };
  const label = a.label;
  if (a.focus === "merchant") {
    const top = await data.run((s) => q.merchants(s, p, 3, a.order));
    if (!top.length) return { text: `${label} 지출 기록이 없어요.` };
    return {
      text: a.order === "amount" ? `${label} 가장 많이 쓴 곳은 ${top[0].title}(${W(top[0].amount)})이에요.` : `${label} 가장 자주 결제한 곳은 ${ida(top[0].title)}.`,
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
        text: `${label}에는 지출 기록이 없는 날이 ${noSpend}일이에요.`,
        facts,
        card: { kind: "rows", title: `${label} 기록`, rows: [{ label: "지출 기록이 없는 날", value: `${noSpend}일` }, { label: "지출 기록이 있는 날", value: `${d.spent.length}일` }] },
      };
    }
    if (!d.spent.length) return { text: `${label} 지출 기록이 없어요.` };
    const top = d.spent.slice(0, 3);
    return {
      text: `${label} 가장 많이 쓴 날은 ${md(top[0].date)}이에요.`,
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
  if (!cur.count && a.focus !== "compare") return { text: `${label} ${what}지출 기록이 없어요.` };
  const diff = cur.total - prev.total;
  if (a.focus === "compare" && (!cur.count || !prev.count)) {
    const missing = !cur.count ? label : "직전 같은 기간";
    return { text: missing + "에 " + what + "지출 기록이 없어 비교하기 어려워요." };
  }
  const diffText = prev.count ? (diff === 0 ? "같은 금액을 썼어요" : diff > 0 ? `${W(diff)} 더 썼어요` : `${W(-diff)} 덜 썼어요`) : "";
  const prevLabel = `직전 같은 기간(${md(prevP.from)}~${md(prevP.to)})`;
  if (a.focus === "habit") return habit(cur, prev, prevLabel, label, data, p);
  const facts = [`${label} ${what}지출 ${W(cur.total)}(${cur.count}건, 고정지출 자동 기록 제외)`];
  if (!a.categoryName) cur.byCategory.slice(0, 3).forEach((c) => facts.push(`${c.name} ${W(c.amount)} ${pct(c.amount, cur.total)}%`));
  if (prev.count) facts.push(`${prevLabel} ${W(prev.total)}, ${diffText}`);
  const rows: Row[] = a.categoryName
    ? [{ label: `${label} ${a.categoryName}`, value: W(cur.total), sub: `${cur.count}건` }]
    : cur.byCategory.slice(0, 3).map((c) => ({ label: c.name, value: W(c.amount), sub: `${pct(c.amount, cur.total)}%` }));
  if (prev.count) rows.push({ label: "직전 같은 기간", value: W(prev.total), sub: diffText });
  const first = a.focus === "total" || a.categoryName || !cur.byCategory.length
    ? `${label} ${what}지출은 ${W(cur.total)}이에요.`
    : `${topic(label)} ${cur.byCategory[0].name} 지출이 가장 많아요.`;
  return {
    text: a.focus === "compare" && prev.count ? `${topic(label)} 직전 같은 기간보다 ${diffText}.` : first,
    facts,
    direction: prev.count && diff !== 0 ? (diff > 0 ? "more" : "less") : undefined,
    card: { kind: "rows", title: `${label} ${what}지출 ${W(cur.total)}`, rows, note: "고정지출 자동 기록 제외" },
  };
}

/** 절약 피드백: only from the user's own records; too little data → say so. */
async function habit(cur: q.Spending, prev: q.Spending, prevLabel: string, label: string, data: Data, p: q.Period): Promise<Answer> {
  if (cur.count < 5 || !prev.count) {
    return { text: "아직 기록이 적어서 소비 습관을 말하기 어려워요. 기록이 더 쌓이면 지난 기간과 비교해 드릴게요." };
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
      ? `직전 같은 기간보다 ${rise.name}에 ${W(rise.delta)} 더 썼어요.`
      : `직전 같은 기간보다 늘어난 카테고리는 없어요.`,
    facts,
    direction: cur.total > prev.total ? "more" : cur.total < prev.total ? "less" : undefined,
    card: { kind: "rows", title: "소비 습관", rows, note: "입력한 기록 기준이에요" },
  };
}
