// 2.x → 3.0 automatic move. 2.x kept its login token on the phone; when 3.0 opens for the first time it reads
// that account from the old server once, writes it into the device ledger and forgets the token.
// Only runs while the device ledger is still empty (never overwrites records made on this device).
import { legacyRows, type LegacySnapshot } from "@/local/legacy";
import { addDays, dateOf } from "@/local/time";
import { readStorage, writeStorage } from "./storage";

export const LEGACY_TOKEN_KEY = "flexable.service.token";
/** The 2.x server (kept running for a short time after 3.0 so accounts can move). */
export const LEGACY_API = "https://flex-able-sh.duckdns.org/api/v1";
const TIMEOUT_MS = 20_000;
/** 첫 확인(/me)은 짧게: 오프라인으로 처음 열 때 시작 화면을 오래 막지 않는다. 실패하면 토큰을 두고 다음에 다시 한다 */
const FIRST_TIMEOUT_MS = 8_000;
/** Transactions are read year by year (server limit 366 days), back to this year. */
const OLDEST_YEAR = 2016;

type Obj = Record<string, unknown>;
type Fetch = (url: string, init: { headers: Record<string, string>; signal?: AbortSignal }) => Promise<{ status: number; json(): Promise<unknown> }>;

class Expired extends Error {}

export type LegacyResult =
  /** No 2.x token on this phone. */
  | "none"
  /** Moved; the token is gone. */
  | "moved"
  /** The token no longer works (expired or account deleted); it is gone, nothing moved. */
  | "expired"
  /** Network or server trouble; the token is kept to try again on the next start. */
  | "failed";

export async function readLegacyToken() {
  return readStorage(LEGACY_TOKEN_KEY);
}

export async function forgetLegacyToken() {
  await writeStorage(LEGACY_TOKEN_KEY, null).catch(() => {});
}

/** Only the initial identity check can establish that the token no longer works. */
export async function readLegacyAccount(token: string, now: number, fetcher: Fetch = fetch as unknown as Fetch): Promise<LegacySnapshot> {
  const get = async (path: string): Promise<unknown> => {
    const controller = typeof AbortController === "undefined" ? undefined : new AbortController();
    const timer = controller ? setTimeout(() => controller.abort(), path === "/me" ? FIRST_TIMEOUT_MS : TIMEOUT_MS) : undefined;
    try {
      const res = await fetcher(LEGACY_API + path, {
        headers: { Authorization: "Bearer " + token, Accept: "application/json" },
        signal: controller?.signal,
      });
      if (path === "/me" && (res.status === 401 || res.status === 403)) throw new Expired();
      if (res.status < 200 || res.status >= 300) throw new Error("legacy " + path + " " + res.status);
      return await res.json();
    } finally {
      if (timer) clearTimeout(timer);
    }
  };
  const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null);
  const required = (value: unknown) => {
    const result = obj(value);
    if (!result) throw new Error("Invalid legacy response");
    return result;
  };
  const items = (v: unknown): Obj[] => {
    const arr = Array.isArray(v) ? v : Array.isArray(obj(v)?.items) ? (obj(v)!.items as unknown[]) : null;
    if (!arr) throw new Error("Missing legacy list");
    return arr.map(required);
  };

  const me = required(await get("/me"));
  if (typeof me.onboarded !== "boolean") throw new Error("legacy /me");
  // Asking for today first lets the server record due fixed expenses and paydays before we copy them.
  if (me.onboarded === true) required(await get("/budget/today"));
  const settings = me.onboarded === true ? required(await get("/budget/settings")) : null;
  const dayWeights = settings ? required(await get("/budget/day-weights")) : null;
  const categories = items(await get("/categories"));

  const today = dateOf(now);
  const transactions: Obj[] = [];
  // 2.x 서버는 미래 날짜 거래도 받았으니 내년 말까지 읽는다(앞날짜로 적어 둔 기록이 빠지지 않게).
  for (let year = Number(today.slice(0, 4)) + 1; year >= OLDEST_YEAR; year--)
    transactions.push(...items(await get(`/transactions?from=${year}-01-01&to=${year}-12-31`)));
  const plans: Obj[] = [];
  for (const [from, to] of [
    [addDays(today, -365), today],
    [addDays(today, 1), addDays(today, 366)],
  ])
    plans.push(...items(await get(`/scheduled-expenses?from=${from}&to=${to}`)));

  const seed = settings ? required(await get("/budget/seed-money")) : null;
  const wallet = required(await get("/coins"));
  const coinLedger: Obj[] = [];
  let before: unknown = null;
  for (let page = 0; page < 200; page++) {
    const res = required(await get(`/coins/ledger?limit=100${before === null ? "" : `&before=${before}`}`));
    coinLedger.push(...items(res));
    const next = res.nextBefore;
    if (next == null) break;
    if (typeof next !== "number" || !Number.isSafeInteger(next) || next <= 0 ||
        (typeof before === "number" && next >= before) || page === 199)
      throw new Error("Incomplete legacy coin history");
    before = next;
  }
  const outfits = required(await get("/outfits"));
  return { me, settings, dayWeights, categories, transactions, plans, seed, wallet, coinLedger, outfits };
}

/**
 * Moves the 2.x account if this phone still has its token and the device ledger is empty.
 * `ledgerIsEmpty` and `replace` come from the session so this stays testable.
 */
export async function moveLegacyAccount(opts: {
  ledgerIsEmpty: () => Promise<boolean>;
  replace: (rows: ReturnType<typeof legacyRows>) => Promise<void>;
  now?: () => number;
  fetcher?: Fetch;
}): Promise<LegacyResult> {
  let token;
  try { token = await readLegacyToken(); } catch { return "failed"; }
  if (!token) return "none";
  if (!(await opts.ledgerIsEmpty())) {
    // Records were already made on this device (or restored); never overwrite them.
    await forgetLegacyToken();
    return "none";
  }
  const now = (opts.now ?? Date.now)();
  try {
    const snap = await readLegacyAccount(token, now, opts.fetcher);
    await opts.replace(legacyRows(snap, now));
    await forgetLegacyToken();
    return "moved";
  } catch (e) {
    if (e instanceof Expired) {
      await forgetLegacyToken();
      return "expired";
    }
    return "failed";
  }
}
