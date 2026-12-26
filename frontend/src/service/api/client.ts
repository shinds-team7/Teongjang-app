// Shared error reporting and web fixtures during the migration to typed device operations.
import { Platform } from "react-native";
import { loadTodayBudget, localApi, LocalError } from "@/local";

type Answer = { status: number; body?: unknown };
type E2EApi = (path: string, req: { method: string; body?: unknown; key?: string }) => Promise<Answer>;
/**
 * Web only, for browser tests: a test page may set globalThis.__flexableE2EApi before the app loads to answer
 * requests with fixed data (e2e/ui-ux-fixtures.ts). Native apps never look at it. In normal use it is unset.
 */
function e2eApi(): E2EApi | undefined {
  if (Platform.OS !== "web") return undefined;
  const fn = (globalThis as { __flexableE2EApi?: unknown }).__flexableE2EApi;
  return typeof fn === "function" ? (fn as E2EApi) : undefined;
}
async function viaE2E<T>(fn: E2EApi, path: string, method: string, body: unknown, key?: string): Promise<T> {
  const answer = await fn(path, { method, body, key });
  if (answer.status >= 400) {
    const b = (answer.body ?? {}) as { code?: string; message?: string; fields?: Record<string, string> };
    throw new ApiError(b.code ?? "INTERNAL_ERROR", b.message ?? "문제가 생겼어요", b.fields ?? {});
  }
  return (answer.status === 204 ? undefined : answer.body) as T;
}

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
  return runOperation(path, options, () => localApi<T>(path, options));
}

export function getTodayBudget() {
  return runOperation("/budget/today", {}, loadTodayBudget);
}

export async function runOperation<T>(
  path: string,
  options: { method?: string; body?: unknown; key?: string },
  execute: () => Promise<T>,
): Promise<T> {
  try {
    const e2e = e2eApi();
    if (e2e) return await viaE2E<T>(e2e, path, options.method ?? "GET", options.body, options.key);
    return await execute();
  } catch (e) {
    const error =
      e instanceof ApiError
        ? e
        : e instanceof LocalError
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
