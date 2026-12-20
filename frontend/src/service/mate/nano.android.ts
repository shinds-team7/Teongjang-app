import { requireOptionalNativeModule, type EventSubscription } from "expo-modules-core";
import { NanoError, toNanoError, type DownloadEvent, type Nano, type NanoStatus } from "./nanoTypes";

/** Local module `modules/gemini-nano`: Gemini Nano through Android AICore. Runs only on the device. */
type Native = {
  status(): Promise<Exclude<NanoStatus, "MISSING">>;
  download(): Promise<void>;
  generate(id: string, system: string, prompt: string, options: Record<string, number>): Promise<string>;
  cancel(id: string): Promise<void>;
  release(): Promise<void>;
  addListener(event: "onDownload", fn: (e: DownloadEvent) => void): EventSubscription;
  addListener(event: "onChunk", fn: (e: { id: string; text: string }) => void): EventSubscription;
};

const native = requireOptionalNativeModule<Native>("GeminiNano");
let seq = 0;

export const nano: Nano = {
  present: !!native,
  async status() {
    if (!native) return "MISSING";
    try {
      return await native.status();
    } catch (e) {
      throw toNanoError(e);
    }
  },
  async download(onEvent) {
    if (!native) throw new NanoError("UNSUPPORTED");
    const sub = native.addListener("onDownload", onEvent);
    try {
      await native.download();
    } catch (e) {
      sub.remove();
      throw toNanoError(e);
    }
    return () => sub.remove();
  },
  async generate({ system, prompt, temperature = 0, topK = 1, maxOutputTokens = 0, onChunk, signal }) {
    if (!native) throw new NanoError("UNSUPPORTED");
    if (signal?.aborted) throw new NanoError("CANCELLED");
    const id = `g${Date.now()}-${++seq}`;
    const sub = onChunk ? native.addListener("onChunk", (e) => e.id === id && onChunk(e.text)) : null;
    const abort = () => void native.cancel(id).catch(() => {});
    signal?.addEventListener("abort", abort);
    try {
      return await native.generate(id, system, prompt, { temperature, topK, maxOutputTokens });
    } catch (e) {
      throw signal?.aborted ? new NanoError("CANCELLED") : toNanoError(e);
    } finally {
      signal?.removeEventListener("abort", abort);
      sub?.remove();
    }
  },
  async release() {
    await native?.release().catch(() => {});
  },
};
