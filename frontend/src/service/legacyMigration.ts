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
  return readStorage(LEGACY_TOKEN_KEY).catch(() => null);
}

export async function forgetLegacyToken() {
  await writeStorage(LEGACY_TOKEN_KEY, null).catch(() => {});
}

/** Reads the whole 2.x account. Throws Expired on 401/403, Error on anything else. */
export async function readLegacyAccount(token: string, now: number, fetcher: Fetch = fetch as unknown as Fetch): Promise<LegacySnapshot> {
  const get = async (path: string, optional = false): Promise<unknown> => {
    const controller = typeof AbortController === "undefined" ? undefined : new AbortController();
    const timer = controller ? setTimeout(() => controller.abort(), TIMEOUT_MS) : undefined;
    try {
      const res = await fetcher(LEGACY_API + path, {
        headers: { Authorization: "Bearer " + token, Accept: "application/json" },
        signal: controller?.signal,
      });
      if (res.status === 401 || res.status === 403) throw new Expired();
      if (optional && (res.status === 404 || res.status === 400)) return null;
      if (res.status < 200 || res.status >= 300) throw new Error("legacy " + path + " " + res.status);
      return await res.json();
    } finally {
      if (timer) clearTimeout(timer);
    }
  };
  const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null);
  const items = (v: unknown): Obj[] => {
    const arr = Array.isArray(v) ? v : Array.isArray(obj(v)?.items) ? (obj(v)!.items as unknown[]) : [];
    return arr.filter((x): x is Obj => !!obj(x));
  };

  const me = obj(await get("/me"));
  if (!me) throw new Error("legacy /me");
  // Asking for today first lets the server record due fixed expenses and paydays before we copy them.
  if (me.onboarded === true) await get("/budget/today", true).catch((e) => { if (e instanceof Expired) throw e; });
  const settings = me.onboarded === true ? obj(await get("/budget/settings", true)) : null;
  const dayWeights = settings ? obj(await get("/budget/day-weights", true)) : null;
  const categories = items(await get("/categories"));

  const today = dateOf(now);
  const transactions: Obj[] = [];
  for (let year = Number(today.slice(0, 4)); year >= OLDEST_YEAR; year--) {
    const from = `${year}-01-01`;
    const to = year === Number(today.slice(0, 4)) ? addDays(today, 1) : `${year}-12-31`;
    transactions.push(...items(await get(`/transactions?from=${from}&to=${to}`)));
  }
  const plans: Obj[] = [];
  for (const [from, to] of [
    [addDays(today, -365), today],
    [addDays(today, 1), addDays(today, 366)],
  ])
    plans.push(...items(await get(`/scheduled-expenses?from=${from}&to=${to}`, true)));

  const seed = settings ? obj(await get("/budget/seed-money", true)) : null;
  const wallet = obj(await get("/coins", true));
  const coinLedger: Obj[] = [];
  let before: unknown = null;
  for (let page = 0; page < 200; page++) {
    const res = obj(await get(`/coins/ledger?limit=100${before === null ? "" : `&before=${before}`}`, true));
    if (!res) break;
    coinLedger.push(...items(res));
    before = res.nextBefore;
    if (typeof before !== "number") break;
  }
  const outfits = obj(await get("/outfits", true));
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
  const token = await readLegacyToken();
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
