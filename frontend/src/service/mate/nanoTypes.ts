// Types shared by the Gemini Nano wrappers (nano.android.ts: real AICore module; nano.ts: web/iOS).
/**
 * MISSING: this app build has no Gemini Nano module (3.0 builds that got a newer JS update, iOS, web).
 * The screen then keeps the old "업데이트 중" notice instead of saying the device is unsupported.
 */
export type NanoStatus = "AVAILABLE" | "DOWNLOADABLE" | "DOWNLOADING" | "UNAVAILABLE" | "MISSING";

/** Same strings as modules/gemini-nano NanoErrors.kt, plus IN_PROGRESS (one answer at a time). */
export type NanoErrorCode =
  | "UNSUPPORTED"
  | "PREPARING"
  | "BUSY"
  | "QUOTA"
  | "DISK"
  | "BACKGROUND"
  | "TOO_LARGE"
  | "CANCELLED"
  | "SYSTEM_UPDATE"
  | "IN_PROGRESS"
  | "ERROR";

export class NanoError extends Error {
  constructor(
    readonly code: NanoErrorCode,
    readonly retryMs = 0,
  ) {
    super(code);
  }
}

export type DownloadEvent =
  | { state: "started"; total?: number }
  | { state: "progress"; bytes: number }
  | { state: "completed" }
  | { state: "failed"; code: NanoErrorCode; sdkCode?: number };

export type GenerateInput = {
  system: string;
  prompt: string;
  /** 0 = deterministic (intent JSON), a little higher for the reply sentence. */
  temperature?: number;
  topK?: number;
  maxOutputTokens?: number;
  onChunk?: (text: string) => void;
  signal?: AbortSignal;
};

export interface Nano {
  /** false when the native module is not in this build. */
  readonly present: boolean;
  status(): Promise<NanoStatus>;
  /** Starts the download (no-op if already running). Returns an unsubscribe for the events. */
  download(onEvent: (e: DownloadEvent) => void): Promise<() => void>;
  generate(input: GenerateInput): Promise<string>;
  /** Frees the model when leaving the screen. */
  release(): Promise<void>;
}

const CODES: NanoErrorCode[] = [
  "UNSUPPORTED", "PREPARING", "BUSY", "QUOTA", "DISK", "BACKGROUND", "TOO_LARGE", "CANCELLED", "SYSTEM_UPDATE", "IN_PROGRESS",
];

/** Native rejections carry `code` and a message like "retryMs=1234". Anything else is ERROR. */
export function toNanoError(e: unknown): NanoError {
  if (e instanceof NanoError) return e;
  const raw = e as { code?: unknown; message?: unknown } | null;
  const code = CODES.find((c) => c === raw?.code) ?? "ERROR";
  const m = typeof raw?.message === "string" ? raw.message.match(/retryMs=(\d+)/) : null;
  return new NanoError(code, m ? Number(m[1]) : 0);
}
