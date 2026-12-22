import { NanoError, type Nano } from "./nanoTypes";

/**
 * Web and iOS have no Gemini Nano: the AI 메이트 keeps the "업데이트 중" notice there.
 * Web only, for browser tests: a test page may set globalThis.__flexableE2ENano to a fake model
 * (e2e/helpers.ts). Its answers are canned test data, never a real model result.
 */
function e2e(): Nano | null {
  const fake = (globalThis as { __flexableE2ENano?: Nano }).__flexableE2ENano;
  return typeof window !== "undefined" && fake ? fake : null;
}

export const nano: Nano = {
  get present() {
    return !!e2e();
  },
  status: () => e2e()?.status() ?? Promise.resolve("MISSING"),
  download: (onEvent) => e2e()?.download(onEvent) ?? Promise.reject(new NanoError("UNSUPPORTED")),
  generate: (input) => e2e()?.generate(input) ?? Promise.reject(new NanoError("UNSUPPORTED")),
  release: () => e2e()?.release() ?? Promise.resolve(),
};
