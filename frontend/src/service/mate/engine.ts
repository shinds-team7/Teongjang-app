// One AI 메이트 turn: intent (Nano) → validated action → ledger answer (app sentence + card) → optional number-free comment (Nano).
// Nothing here writes to the ledger: proposals come back as cards the user confirms on screen.
import type { MateId } from "../chatbot/model";
import { answer, type Answer, type Data } from "./answer";
import { intentSystem, parseModelJson, resolve, type Action, type Ctx } from "./intent";
import { acceptComment, narratePrompt, narrateSystem, withComment } from "./narrate";
import { NanoError, type Nano } from "./nanoTypes";

export const MAX_QUESTION = 300;

export type Turn = { action: Action; answer: Answer; reply: string };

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
  const ask = () => nano.generate({ system: intentSystem(ctx), prompt: text, temperature: 0, topK: 1, maxOutputTokens: 256, signal });
  let json = parseModelJson(await ask());
  // One retry for broken JSON: a small model sometimes adds prose around it.
  if (!json) json = parseModelJson(await ask());
  const action = resolve(json, text, ctx);
  const result = await answer(action, args.data, ctx.today);
  if (signal.aborted) throw new NanoError("CANCELLED");
  if (!result.facts?.length) return { action, answer: result, reply: result.text };
  let reply = result.text;
  // The app's sentence (with the numbers) shows right away; the comment streams after it only while it passes.
  args.onChunk?.(result.text);
  try {
    let sofar = "";
    const raw = await nano.generate({
      system: narrateSystem(args.mate),
      prompt: narratePrompt(text, result.facts),
      temperature: 0.3,
      topK: 8,
      maxOutputTokens: 120,
      signal,
      onChunk: (chunk) => {
        sofar += chunk;
        args.onChunk?.(withComment(result.text, acceptComment(sofar, result.direction)));
      },
    });
    reply = withComment(result.text, acceptComment(raw, result.direction));
  } catch (e) {
    // The numbers are already in the app's sentence and card; a failed comment is simply left out.
    if (signal.aborted || (e instanceof NanoError && e.code === "CANCELLED")) throw e;
  }
  return { action, answer: result, reply };
}
