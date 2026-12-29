// One AI 메이트 turn: rules or Nano → validated action → ledger answer (app sentence + card) → optional number-free comment (Nano).
// Nothing here writes to the ledger: proposals come back as cards the user confirms on screen.
import type { MateId } from "../chatbot/model";
import { answer, type Answer, type Data } from "./answer";
import { directAction, promptFor } from "./routing";
import { parseModelJson, resolve, type Action, type Ctx } from "./intent";
import { acceptComment, narratePrompt, narrateSystem, withComment } from "./narrate";
import { NanoError, type Nano } from "./nanoTypes";

export const MAX_QUESTION = 300;

export type Turn = { action: Action; answer: Answer; reply: string };

export function nextContext({ action, answer }: Pick<Turn, "action" | "answer">) {
  const pendingPlan = answer.card?.kind === "plan" ? answer.card.draft : null;
  const focusDate = action.kind === "datedBudget" || action.kind === "simulate"
    ? action.date ?? undefined : pendingPlan?.date;
  const budgetFollowUp = action.kind === "datedBudget" || (action.kind === "budget" && action.scope === "today");
  const lastSpend = action.kind === "simulate" && action.mode === "spend" && answer.card?.kind === "change"
    ? { amount: action.amount, date: action.date, title: action.title } : undefined;
  return { pendingPlan, focusDate, budgetFollowUp, lastSpend, offer: action.kind === "ask" ? action.offer : undefined };
}

export async function runTurn(args: {
  text: string;
  mate: MateId;
  ctx: Ctx;
  data: Data;
  nano: Nano;
  signal: AbortSignal;
  /** Streaming text of the re-worded reply (may be replaced by the app's sentence at the end). */
  onChunk?: (sofar: string) => void;
}): Promise<Turn> {
  const { nano, signal, ctx } = args;
  const text = args.text.trim().slice(0, MAX_QUESTION);
  if (signal.aborted) throw new NanoError("CANCELLED");
  const direct = directAction(text, ctx);
  const action = direct ?? await interpret();
  async function interpret() {
    const system = promptFor(text, ctx);
    const ask = () => nano.generate({ system, prompt: text, temperature: 0, topK: 1, maxOutputTokens: 256, signal });
    const json = parseModelJson(await ask()) ?? parseModelJson(await ask());
    return resolve(json, text, ctx);
  }
  if (signal.aborted) throw new NanoError("CANCELLED");
  const result = await answer(action, args.data, ctx.today, args.mate);
  if (signal.aborted) throw new NanoError("CANCELLED");
  // Nano can mistake a hypothetical shortfall for money already spent or claim tomorrow's
  // budget is empty. The comparison card and ledger sentence already cover both outcomes.
  if (direct || action.kind === "simulate" || !result.facts?.length) return { action, answer: result, reply: result.text };
  let reply = result.text;
  // The app's sentence (with the numbers) shows right away. The comment is checked only once it is complete
  // and then appears whole, so a sentence never shows up and vanishes mid-way.
  args.onChunk?.(result.text);
  try {
    const raw = await nano.generate({
      system: narrateSystem(args.mate),
      prompt: narratePrompt(text, result.facts),
      temperature: 0.3,
      topK: 8,
      maxOutputTokens: 120,
      signal,
    });
    reply = withComment(result.text, acceptComment(raw, result.direction, args.mate));
  } catch (e) {
    // The numbers are already in the app's sentence and card; a failed comment is simply left out.
    if (signal.aborted || (e instanceof NanoError && e.code === "CANCELLED")) throw e;
  }
  return { action, answer: result, reply };
}
