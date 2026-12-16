// One-time move of a 2.x account into the device ledger (3.0). The app reads the old server with the login
// token 2.x left on the phone, and this file turns those answers into ledger rows. Pure: no network here.
import { EVEN, previousPayday, type Preset } from "./budget";
import {
  C,
  type CategoryRow,
  type CoinReason,
  type CoinRow,
  type FixedRow,
  type OwnedOutfitRow,
  type PlanRow,
  type ProtectedRow,
  type SeedAdditionRow,
  type SeedEntryRow,
  type Settings,
  type TxRow,
  type WalletRow,
  type Profile,
} from "./ledger";
import type { Change } from "./store";
import { addDays, dateOf, isDate, parseInstant, startOf } from "./time";

type Obj = Record<string, unknown>;

/** What the old server answered. Fields may be missing on older server builds; defaults fill them. */
export type LegacySnapshot = {
  me: Obj;
  settings: Obj | null;
  dayWeights: Obj | null;
  categories: Obj[];
  transactions: Obj[];
  plans: Obj[];
  seed: Obj | null;
  wallet: Obj | null;
  coinLedger: Obj[];
  outfits: Obj | null;
};

const PRESETS: Preset[] = ["EVEN", "RECORD", "WEEKEND", "WEEKDAY", "CUSTOM"];
const REASONS: CoinReason[] = [
  "SIGNUP_GIFT",
  "BUDGET_BONUS",
  "PASSIVE",
  "REFERRAL_INVITEE",
  "REFERRAL_INVITER",
  "PURCHASE",
  "REFUND",
  "ATTENDANCE",
  "AD_REWARD",
  "AD_BONUS",
];

function num(v: unknown, fallback = 0) {
  return typeof v === "number" && Number.isFinite(v) ? Math.trunc(v) : fallback;
}
function str(v: unknown, fallback = "") {
  return typeof v === "string" ? v : fallback;
}
function instant(v: unknown, fallback: number) {
  try {
    return parseInstant(v);
  } catch {
    return fallback;
  }
}
function list(v: unknown): Obj[] {
  return Array.isArray(v) ? v.filter((x): x is Obj => !!x && typeof x === "object") : [];
}

/** Builds every ledger row from the old server's answers. `now` is the moment of the move. */
export function legacyRows(snap: LegacySnapshot, now: number): Change[] {
  const rows: Change[] = [];
  const seq = new Map<string, number>();
  const put = (col: string, id: string | number, value: unknown) => {
    rows.push({ col, id: String(id), value });
    if (typeof id === "number") seq.set(col, Math.max(seq.get(col) ?? 0, id));
  };
  const today = dateOf(now);
  const createdAt = instant(snap.me.createdAt, now);
  const st = snap.settings;
  // A successful move permanently removes the only credential. Reject incomplete financial data.
  if (st) {
    if (![st.balance, st.payday, st.cardUnpaid, st.seedBase].every(Number.isSafeInteger) ||
        !Array.isArray(st.fixedExpenses) || !Array.isArray(st.protectedItems) ||
        !Array.isArray(snap.dayWeights?.weights) || snap.dayWeights.weights.length !== 7 ||
        !Number.isSafeInteger(snap.seed?.saved) || !Array.isArray(snap.seed?.entries))
      throw new Error("Incomplete legacy budget");
    parseInstant(st.balanceAt);
  }
  if (!Number.isSafeInteger(snap.wallet?.balance) || !Array.isArray(snap.outfits?.items))
    throw new Error("Incomplete legacy wallet");

  put(C.single, "profile", { createdAt, legacyPeakLevel: num(snap.outfits.peakLevel), onboarded: !!st && snap.me.onboarded === true } satisfies Profile);

  // Categories keep their ids so transactions and plans still point at them.
  const categoryIds = new Set<number>();
  snap.categories.forEach((c, i) => {
    const id = num(c.id);
    const type = c.type === "INCOME" ? "INCOME" : "EXPENSE";
    if (id <= 0 || categoryIds.has(id)) throw new Error("Invalid legacy category");
    categoryIds.add(id);
    put(C.categories, id, {
      id,
      name: str(c.name, "기타"),
      type,
      color: str(c.color, "#98A2B3"),
      icon: str(c.icon, "pricetag"),
      isDefault: c.isDefault === true,
      sortOrder: i,
      createdAt,
    } satisfies CategoryRow);
  });

  if (st) {
    const payday = num(st.payday, 25);
    const weights = snap.dayWeights;
    const preset = PRESETS.includes(weights?.preset as Preset) ? (weights!.preset as Preset) : "EVEN";
    const raw = weights?.weights;
    const dayWeights = Array.isArray(raw) && raw.length === 7 ? raw.map((w) => num(w)) : [];
    put(C.single, "settings", {
      balance: num(st.balance),
      balanceAt: instant(st.balanceAt, now),
      payday,
      incomeAmount: num(st.incomeAmount),
      cardUnpaid: num(st.cardUnpaid),
      updatedAt: instant(st.updatedAt, now),
      seedBase: num(st.seedBase),
      // The server already recorded fixed expenses and paydays up to today (we asked for today first),
      // so the device only records what comes due from tomorrow and from the next payday.
      fixedPostingSince: startOf(addDays(today, 1)),
      dayPreset: dayWeights.length === 7 ? preset : "EVEN",
      dayWeights: dayWeights.length === 7 ? dayWeights : [...EVEN],
      dayWeightsChosenAt: now,
      incomePostedOn: previousPayday(today, payday),
    } satisfies Settings);
    list(st.fixedExpenses).forEach((f, i) => {
      const id = num(f.id);
      if (id > 0) put(C.fixed, id, { id, name: str(f.name), amount: num(f.amount), day: num(f.day, 1), sortOrder: i } satisfies FixedRow);
    });
    list(st.protectedItems).forEach((p, i) => {
      const id = num(p.id);
      if (id > 0) put(C.protected, id, { id, name: str(p.name), amount: num(p.amount), sortOrder: i } satisfies ProtectedRow);
    });
  }

  const known = (id: number) => categoryIds.has(id);
  const seenTx = new Set<number>();
  for (const t of snap.transactions) {
    const id = num(t.id);
    const categoryId = num(t.categoryId, num((t.category as Obj | null)?.id));
    if (id <= 0 || seenTx.has(id) || !known(categoryId) || !Number.isSafeInteger(t.amount) ||
        num(t.amount) <= 0 || (t.type !== "INCOME" && t.type !== "EXPENSE"))
      throw new Error("Invalid legacy transaction");
    seenTx.add(id);
    const at = parseInstant(t.occurredAt);
    const created = instant(t.createdAt, at);
    put(C.transactions, id, {
      id,
      categoryId,
      type: t.type === "INCOME" ? "INCOME" : "EXPENSE",
      amount: num(t.amount),
      title: str(t.title),
      memo: typeof t.memo === "string" ? t.memo : null,
      occurredAt: at,
      createdAt: created,
      updatedAt: created,
      idempotencyKey: null,
      fromFixed: t.fromFixed === true,
    } satisfies TxRow);
  }

  const seenPlan = new Set<number>();
  for (const p of snap.plans) {
    const id = num(p.id);
    const categoryId = num(p.categoryId, num((p.category as Obj | null)?.id));
    if (id <= 0 || seenPlan.has(id) || !known(categoryId) || !isDate(p.date) ||
        !Number.isSafeInteger(p.amount) || num(p.amount) <= 0) throw new Error("Invalid legacy plan");
    seenPlan.add(id);
    const created = instant(p.createdAt, now);
    put(C.plans, id, {
      id,
      categoryId,
      amount: num(p.amount),
      title: str(p.title),
      date: p.date,
      createdAt: created,
      updatedAt: instant(p.updatedAt, created),
    } satisfies PlanRow);
  }

  // Seed money: the server shows only the latest entries, so the rest becomes one correction that keeps the total.
  if (snap.seed) {
    let entryId = 0;
    let additionId = 0;
    let shown = 0;
    let oldest = now;
    for (const e of list(snap.seed.entries)) {
      const amount = num(e.amount);
      const at = instant(e.createdAt, now);
      oldest = Math.min(oldest, at);
      shown += amount;
      if (e.choice === "EXTRA" || e.choice === "ADJUSTMENT") {
        additionId++;
        put(C.seedAdditions, additionId, { id: additionId, amount, adjustment: e.choice === "ADJUSTMENT", createdAt: at } satisfies SeedAdditionRow);
      } else {
        const choice = e.choice === "GOAL" || e.choice === "ALL" ? e.choice : "MANUAL";
        entryId++;
        put(C.seedEntries, entryId, { id: entryId, cycleEnd: isDate(e.cycleEnd) ? e.cycleEnd : dateOf(at), choice, amount, createdAt: at } satisfies SeedEntryRow);
      }
    }
    const rest = num(snap.seed.saved) - shown;
    if (rest !== 0) {
      additionId++;
      put(C.seedAdditions, additionId, { id: additionId, amount: rest, adjustment: true, createdAt: Math.min(oldest, createdAt) - 1 } satisfies SeedAdditionRow);
    }
  }

  // Coins: the history as it was, already seen (no reward pop-ups), and the server's balance.
  const seenCoin = new Set<number>();
  let gift = false;
  for (const l of snap.coinLedger) {
    const id = num(l.id);
    const reason = l.reason as CoinReason;
    if (id <= 0 || seenCoin.has(id) || !REASONS.includes(reason)) throw new Error("Invalid legacy coin");
    seenCoin.add(id);
    const at = instant(l.createdAt, now);
    const refKey =
      reason === "SIGNUP_GIFT"
        ? "once"
        : reason === "BUDGET_BONUS" && isDate(l.refDate)
          ? l.refDate
          : reason === "ATTENDANCE" ? dateOf(at)
          : reason === "PURCHASE" && typeof l.outfitId === "string"
            ? l.outfitId
            : "legacy-" + id;
    if (reason === "SIGNUP_GIFT") gift = true;
    put(C.coins, id, { id, reason, refKey, amount: num(l.amount), notifiedAt: at, createdAt: at } satisfies CoinRow);
  }
  if (!gift) {
    // Without this row the device would never give the start gift again anyway (the profile exists),
    // but keep the "once" key so nothing can add it twice.
    const id = (Math.max(0, ...seenCoin) || 0) + 1;
    put(C.coins, id, { id, reason: "SIGNUP_GIFT", refKey: "once", amount: 0, notifiedAt: createdAt, createdAt } satisfies CoinRow);
  }
  const outfitList = snap.outfits;
  const equipped = typeof outfitList?.equippedOutfitId === "string" ? outfitList.equippedOutfitId : null;
  put(C.single, "wallet", {
    balance: num(snap.wallet?.balance, num(outfitList?.balance)),
    passiveDate: null,
    passiveStartedAt: null,
    passiveCollected: 0,
    equippedOutfitId: equipped,
  } satisfies WalletRow);
  // Owned costumes, level ones included: the level history stays on the server, so keep what was unlocked.
  for (const o of list(outfitList?.items))
    if (o.owned === true && typeof o.id === "string") put(C.outfits, o.id, { outfitId: o.id, acquiredAt: now } satisfies OwnedOutfitRow);

  for (const [col, n] of seq) rows.push({ col: "seq", id: col, value: n });
  return rows;
}
