// The app's data API. Since 3.0 there is no server: the same paths are answered by the encrypted ledger on the
// device (src/local). Screens keep calling api("/budget/today") etc. and get the same shapes as before.
import { localApi, LocalError } from "@/local";

export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public fields: Record<string, string> = {},
  ) {
    super(message);
  }
}
// Bumped when the ledger is reset so a late result from before the reset cannot touch the new state.
let generation = 0;
export function bumpSession() {
  generation++;
}
export function sessionGeneration() {
  return generation;
}
export type ApiFailure = {
  path: string;
  method: string;
  status: number;
  code?: string;
  message: string;
};
let failureListener: ((f: ApiFailure) => void) | undefined;
/** Reports failed requests (error log). Bodies are never passed. */
export function setApiErrorListener(listener: (f: ApiFailure) => void) {
  failureListener = listener;
}
export async function api<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    key?: string;
    signal?: AbortSignal;
    timeoutMs?: number;
  } = {},
): Promise<T> {
  try {
    return await localApi<T>(path, { method: options.method, body: options.body, key: options.key });
  } catch (e) {
    const error =
      e instanceof LocalError
        ? new ApiError(e.code, e.message, { ...e.fields })
        : new ApiError("STORAGE", "기기에 저장된 기록을 읽거나 쓰지 못했어요. 앱을 다시 열어 주세요");
    try {
      failureListener?.({
        path,
        method: options.method ?? "GET",
        status: 0,
        code: error.code,
        message: e instanceof Error ? e.message : String(e),
      });
    } catch {}
    throw error;
  }
}
export function errorText(e: unknown, deletion = false) {
  if (!(e instanceof ApiError)) return "문제가 생겼어요. 다시 시도해 주세요";
  if (e.code === "INTERNAL_ERROR")
    return deletion
      ? "삭제하지 못했어요. 잠시 후 다시 시도해 주세요"
      : "불러오지 못했어요. 잠시 후 다시 시도해 주세요";
  return e.message;
}
