// Dev command only. Never use the app's ledger, user prompts or real account.
import { evaluationLedger, profiles } from "./evaluationLedger";
import { questions, freshQuestions, matches, expectedIntent } from "./realQuestions";
import { recheckIndices } from "./recheck";
import { nextContext, runTurn } from "./engine";
import { conversations, matchesStep } from "./conversationCases";
import { evaluationCases, evaluationToday } from "./evaluationCases";
import { parseModelJson } from "./intent";
import type { Nano } from "./nanoTypes";

export async function benchmark(nano: Nano, signal: AbortSignal, progress: (s: string) => void, batch = 0) {
  if (batch === 23) {
    let matched = 0;
    const mates = ["FRIEND", "COACH", "ANALYST"] as const;
    for (const [index, [profile, steps]] of conversations.entries()) {
      if (signal.aborted) break;
      const { data, categories, store } = await evaluationLedger(profile);
      const before = JSON.stringify(await store.snapshot());
      let context: Partial<ReturnType<typeof nextContext>> = {};
      let ok = true;
      const start = Date.now();
      let first = 0;
      for (const [i, step] of steps.entries()) {
        if (signal.aborted) return "평가 중단";
        progress(`대화 ${index + 1} / ${conversations.length} · 질문 ${i + 1} / ${steps.length}`);
        const turn = await runTurn({
          text: step[0], mate: mates[index % mates.length], ctx: { today: evaluationToday, categories, ...context },
          data, nano, signal,
        });
        if (!i) first = Date.now() - start;
        if (!matchesStep(step, turn)) ok = false;
        context = nextContext(turn);
      }
      const unchanged = before === JSON.stringify(await store.snapshot());
      ok = ok && unchanged;
      if (ok) matched++;
      console.info("MateEval", JSON.stringify({
        index, batch, total: conversations.length, ok, unchanged, first, ms: Date.now() - start,
      }));
    }
    return `기대 결과 일치 ${matched} / ${conversations.length}`;
  }
  // Batch 0 keeps the original 300-case regression. Batches 1–16 develop, 17–20 evaluate.
  const ordered = [...questions.filter((q) => !q.final), ...questions.filter((q) => q.final)];
  const cases =
    batch === 22
      ? freshQuestions
      : batch === 21
        ? recheckIndices.map((i) => ordered[i])
        : batch
          ? ordered.slice((batch - 1) * 100, batch * 100)
          : evaluationCases;
  const ledgers = await Promise.all(profiles.map(evaluationLedger));
  let matched = 0;
  for (const [index, item] of cases.entries()) {
    if (signal.aborted) break;
    // A rerun uses the original profile, even after compacting the failed rows.
    const sourceIndex = batch === 21 ? recheckIndices[index] : (batch - 1) * 100 + index;
    const originalBatch = Math.floor(sourceIndex / 100) + 1;
    const offset = sourceIndex % 100;
    const { data, categories } =
      ledgers[batch ? (offset + Math.floor(offset / 10) + originalBatch) % profiles.length : 1];
    let focusDate: string | undefined;
    if ("previous" in item && item.previous) {
      const prior = await runTurn({
        text: item.previous,
        mate: "ANALYST",
        ctx: { today: evaluationToday, categories },
        signal,
        data,
        nano,
      });
      if (prior.action.kind === "datedBudget") focusDate = prior.action.date;
    }
    const start = Date.now();
    let first: number | undefined;
    let broken = 0;
    let intentOK: boolean | null = null;
    let calls = 0;
    let comment = false;
    progress("기기 평가 " + (index + 1) + " / " + cases.length);
    const turn = await runTurn({
      text: item.text,
      mate: "ANALYST",
      ctx: { today: evaluationToday, categories, focusDate },
      signal,
      data,
      onChunk: () => {
        first = Date.now() - start;
      },
      nano: {
        ...nano,
        async generate(input) {
          calls++;
          const raw = await nano.generate(input);
          if (input.temperature === 0) {
            const json = parseModelJson(raw);
            if (!json) broken++;
            intentOK =
              json?.intent ===
              ("expected" in item
                ? expectedIntent(item)
                : item.kind === "datedBudget"
                  ? "BUDGET"
                  : item.kind.toUpperCase());
          } else comment = true;
          return raw;
        },
      },
    });
    const a = turn.action;
    const date = a.kind === "plan" ? a.draft.date : a.kind === "datedBudget" || a.kind === "simulate" ? a.date : null;
    const amount =
      a.kind === "plan"
        ? a.draft.amount
        : a.kind === "simulate"
          ? a.amount
          : a.kind === "record"
            ? a.items[0]?.amount
            : a.kind === "edit"
              ? a.change.amount
              : null;
    const ok =
      "expected" in item ? matches(item, a) : a.kind === item.kind && date === item.date && amount === item.amount;
    if (ok) matched++;
    const ms = Date.now() - start;
    console.info(
      "MateEval",
      JSON.stringify({
        index,
        batch,
        total: cases.length,
        sourceIndex: batch && batch !== 22 ? sourceIndex : null,
        focusOK: "from" in item && item.from ? a.kind === "spending" && a.focus === item.expected : null,
        periodOK: "from" in item && item.from ? a.kind === "spending" && a.from === item.from : null,
        ok,
        calls,
        skipped: calls === 0,
        intentOK,
        broken,
        dateOK: item.date ? date === item.date : null,
        amountOK:
          "expected" in item && (item.expected === "safe" || item.expected === "clarify")
            ? null
            : item.amount != null
              ? amount === item.amount
              : "expected" in item && item.expected === "plan"
                ? amount === 30000
                : null,
        ask: a.kind === "ask",
        first: first ?? ms,
        ms,
        dropped: comment ? turn.reply === turn.answer.text : null,
      }),
    );
  }
  return "기대 결과 일치 " + matched + " / " + cases.length;
}
