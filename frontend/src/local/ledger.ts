// On-device ledger: the services the former server ran (budget, transactions, categories, plans, savings,
// coins, outfits), ported rule for rule. Every public method runs inside Store.run (one request at a time).
// Amounts are whole won; instants are epoch ms; dates are Seoul "YYYY-MM-DD".
import type { components } from "../service/api/schema";
import {
  characterLevel,
  characterScore,
  computeToday,
  EVEN,
  fixedWeights,
  incomeDayIn,
  keptBudget,
  MIN_DAYS,
  MIN_WEEKDAYS,
  nextPayday,
  paydayIn,
  previousPayday,
  RECORD_MONTHS,
  WEEKDAY,
  WEEKEND,
  WEIGHT_MAX,
  WEIGHT_MIN,
  weightsFromRecords,
  type CharacterResult,
  type DaySetting,
  type Plan,
  type Preset,
  type TodayResult,
  type Tx,
} from "./budget";
import { fail, invalid, LocalError } from "./errors";
import { sha256Hex } from "./sha256";
import type { Query } from "./query";
import type { Store } from "./store";
import {
  addDays,
  addMonths,
  dateOf,
  daysBetween,
  formatInstant,
  isDate,
  parseInstant,
  plusMonths,
  startOf,
  weekStart,
  yearMonthOf,
  type LocalDate,
} from "./time";

type S = components["schemas"];
export type TxType = "EXPENSE" | "INCOME";
export const MAX_AMOUNT = 999_999_999_999;

// ---- stored rows ----
export type Profile = { createdAt: number; onboarded: boolean; recordsOnly?: boolean; legacyPeakLevel?: number };
export type Settings = {
  balance: number;
  balanceAt: number;
  payday: number;
  incomeAmount: number;
  cardUnpaid: number;
  updatedAt: number;
  seedBase: number;
  fixedPostingSince: number | null;
  dayPreset: Preset;
  dayWeights: number[];
  dayWeightsChosenAt: number | null;
  incomePostedOn: LocalDate | null;
};
export type FixedRow = { id: number; name: string; amount: number; day: number; sortOrder: number };
export type ProtectedRow = { id: number; name: string; amount: number; sortOrder: number };
export type CategoryRow = {
  id: number;
  name: string;
  type: TxType;
  color: string;
  icon: string;
  isDefault: boolean;
  sortOrder: number;
  createdAt: number;
};
export type TxRow = {
  id: number;
  categoryId: number;
  type: TxType;
  amount: number;
  title: string;
  memo: string | null;
  occurredAt: number;
  createdAt: number;
  updatedAt: number;
  idempotencyKey: string | null;
  fromFixed: boolean;
};
export type PlanRow = {
  id: number;
  categoryId: number;
  amount: number;
  title: string;
  date: LocalDate;
  createdAt: number;
  updatedAt: number;
};
export type PostingRow = { id: number; postingKey: string; transactionId: number | null; createdAt: number };
export type DailyBudgetRow = { date: LocalDate; dailyBudget: number };
export type SeedChoice = "GOAL" | "ALL" | "MANUAL" | "EXTRA" | "ADJUSTMENT";
export type SeedEntryRow = { id: number; cycleEnd: LocalDate; choice: SeedChoice; amount: number; createdAt: number };
export type SeedAdditionRow = { id: number; amount: number; adjustment: boolean; createdAt: number };
export type WalletRow = {
  balance: number;
  passiveDate: LocalDate | null;
  passiveStartedAt: number | null;
  passiveCollected: number;
  equippedOutfitId: string | null;
};
export type CoinReason =
  | "SIGNUP_GIFT"
  | "BUDGET_BONUS"
  | "PASSIVE"
  | "REFERRAL_INVITEE"
  | "REFERRAL_INVITER"
  | "PURCHASE"
  | "REFUND"
  | "ATTENDANCE"
  | "AD_REWARD"
  | "AD_BONUS";
export type CoinRow = {
  id: number;
  reason: CoinReason;
  refKey: string;
  amount: number;
  notifiedAt: number | null;
  createdAt: number;
};
export type OwnedOutfitRow = { outfitId: string; acquiredAt: number };

export const C = {
  single: "single",
  fixed: "fixed",
  protected: "protected",
  categories: "categories",
  transactions: "transactions",
  plans: "plans",
  postings: "postings",
  dailyBudgets: "dailyBudgets",
  seedEntries: "seedEntries",
  seedAdditions: "seedAdditions",
  coins: "coins",
  outfits: "outfits",
} as const;

// ---- constants from the former server ----
const DEFAULT_COLOR = "#98A2B3";
const DEFAULT_ICON = "pricetag";
export const EXPENSE_FALLBACK = "기타";
export const INCOME_FALLBACK = "기타 수입";
const DEFAULT_CATEGORIES: [string, TxType, string, string][] = [
  ["식비", "EXPENSE", "#12B76A", "restaurant"],
  ["카페", "EXPENSE", "#F79009", "cafe"],
  ["생활", "EXPENSE", "#15B79E", "cart"],
  ["교통", "EXPENSE", "#2E90FA", "bus"],
  ["주거", "EXPENSE", "#6172F3", "home"],
  ["통신", "EXPENSE", "#0BA5EC", "phone-portrait"],
  ["쇼핑", "EXPENSE", "#7A5AF8", "bag-handle"],
  ["여가", "EXPENSE", "#EE46BC", "film"],
  ["건강", "EXPENSE", "#F04438", "medkit"],
  ["교육", "EXPENSE", "#444CE7", "school"],
  ["구독", "EXPENSE", "#DD2590", "play-circle"],
  [EXPENSE_FALLBACK, "EXPENSE", DEFAULT_COLOR, "ellipsis-horizontal"],
  ["급여", "INCOME", "#2E90FA", "cash"],
  ["용돈", "INCOME", "#12B76A", "gift"],
  ["금융수입", "INCOME", "#F79009", "trending-up"],
  ["환급", "INCOME", "#15B79E", "receipt"],
  ["지원금", "INCOME", "#7A5AF8", "ribbon"],
  [INCOME_FALLBACK, "INCOME", DEFAULT_COLOR, "add-circle"],
];
const FIXED_MEMO = "고정지출 자동 기록";
const FIXED_CATEGORY = "고정지출";
const INCOME_TITLE = "월 수입";
const INCOME_MEMO = "수입일 자동 기록";
const SALARY = "급여";
const SEED_ENTRY_LIMIT = 12;

export const SIGNUP_GIFT = 500;
const BUDGET_BONUS = 5;
const PASSIVE_LIMIT = 10;
const PASSIVE_EVERY = 3600_000;
export const AD_REWARD = 10;
export const AD_DAILY_LIMIT = 3;
const ATTENDANCE_REWARD = 5;
const ATTENDANCE_CYCLE = 7;
const ATTENDANCE_OUTFIT = "outfit-06";
const ONCE = "once";
const LEDGER_MAX_LIMIT = 100;
export const DEFAULT_OUTFIT = "costume-lv1";

/** Outfit catalogue as the server had it after its last migration, in display order. */
export const OUTFITS: { id: string; name: string; price: number | null; unlockLevel: number | null; active: boolean }[] = [
  { id: "costume-lv1", name: "광부", price: null, unlockLevel: 1, active: true },
  { id: "costume-lv2", name: "농부", price: null, unlockLevel: 2, active: true },
  { id: "costume-lv3", name: "상인", price: null, unlockLevel: 3, active: true },
  { id: "costume-lv4", name: "기사", price: null, unlockLevel: 4, active: true },
  { id: "costume-lv5", name: "귀족", price: null, unlockLevel: 5, active: true },
  { id: "costume-lv6", name: "왕족", price: null, unlockLevel: 6, active: true },
  { id: "outfit-01", name: "잭팟", price: 200, unlockLevel: null, active: true },
  { id: "outfit-02", name: "직장냥이", price: 200, unlockLevel: null, active: true },
  { id: "outfit-03", name: "선비냥이", price: 200, unlockLevel: null, active: true },
  { id: "outfit-04", name: "유령냥이", price: 200, unlockLevel: null, active: true },
  { id: "outfit-05", name: "고양마녀", price: 200, unlockLevel: null, active: true },
  { id: "outfit-06", name: "출석 보상", price: null, unlockLevel: null, active: false },
  { id: "outfit-07", name: "달밤 낚시 고양이", price: 200, unlockLevel: null, active: true },
  { id: "outfit-08", name: "산타냥이", price: 200, unlockLevel: null, active: true },
  { id: "outfit-09", name: "상품 09", price: 200, unlockLevel: null, active: false },
  { id: "outfit-10", name: "상품 10", price: 200, unlockLevel: null, active: false },
];

// ---- input checks (same messages as the server's validation) ----
type Body = Record<string, unknown>;
function obj(body: unknown): Body {
  if (!body || typeof body !== "object" || Array.isArray(body)) invalid("body", "입력한 내용을 확인해 주세요");
  return body as Body;
}
function int(v: unknown) {
  return typeof v === "number" && Number.isInteger(v);
}
function amount(
  b: Body,
  field: string,
  opts: { required?: string; min?: number; minMessage: string; label?: string },
): number | null {
  const v = b[field];
  if (v === undefined || v === null) {
    if (opts.required) invalid(field, opts.required);
    return null;
  }
  if (!int(v)) invalid(field, "입력한 내용을 확인해 주세요");
  const n = v as number;
  if (n < (opts.min ?? 1)) invalid(field, opts.minMessage);
  if (n > MAX_AMOUNT) invalid(field, "금액이 너무 커요");
  return n;
}
function text(b: Body, field: string, required: string | null, max: number, tooLong: string, min = 1) {
  const v = b[field];
  if (v === undefined || v === null) {
    if (required) invalid(field, required);
    return null;
  }
  if (typeof v !== "string") invalid(field, "입력한 내용을 확인해 주세요");
  const s = v as string;
  if (s.length < min || s.length > max) invalid(field, tooLong);
  return s;
}
function txType(v: unknown, field: string, message: string): TxType {
  if (v !== "EXPENSE" && v !== "INCOME") invalid(field, message);
  return v as TxType;
}
function date(v: unknown, field: string, message = "날짜를 확인해 주세요"): LocalDate {
  if (!isDate(v)) invalid(field, message);
  return v as LocalDate;
}
function range(from: LocalDate, to: LocalDate) {
  if (to < from) invalid("to", "끝 날짜가 시작 날짜보다 빨라요");
  if (daysBetween(from, to) + 1 > 366) invalid("to", "기간은 최대 366일까지 조회할 수 있어요");
}
function won(n: number) {
  return n.toLocaleString("en-US");
}

export class Ledger {
  constructor(
    private readonly s: Store,
    private readonly clock: () => number = Date.now,
  ) {}

  private now() {
    return this.clock();
  }
  private today() {
    return dateOf(this.now());
  }

  // ---- profile ----

  profile(): Profile {
    return this.s.get<Profile>(C.single, "profile") ?? this.createProfile();
  }

  /** First launch: default categories and the welcome coins, like a new account on the server. */
  private createProfile(): Profile {
    const now = this.now();
    const p: Profile = { createdAt: now, onboarded: false };
    this.s.put(C.single, "profile", p);
    DEFAULT_CATEGORIES.forEach(([name, type, color, icon], i) => {
      const id = this.s.nextId(C.categories);
      this.s.put<CategoryRow>(C.categories, id, { id, name, type, color, icon, isDefault: true, sortOrder: i, createdAt: now });
    });
    this.post(this.wallet(), "SIGNUP_GIFT", ONCE, SIGNUP_GIFT, false);
    return p;
  }

  me(): S["User"] {
    const p = this.profile();
    return { id: 1, email: null, onboarded: p.onboarded, createdAt: formatInstant(p.createdAt), provider: "email", hasPassword: false };
  }

  // ---- settings ----

  private settings(): Settings | undefined {
    return this.s.get<Settings>(C.single, "settings");
  }
  private requireSettings(): Settings {
    return this.settings() ?? fail("BUDGET_NOT_SET");
  }
  private saveSettings(st: Settings) {
    this.s.put(C.single, "settings", st);
  }
  private days(st: Settings): DaySetting {
    return { preset: st.dayPreset, weights: st.dayWeights };
  }
  private fixedOrdered() {
    return this.s.all<FixedRow>(C.fixed).sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
  }
  private protectedOrdered() {
    return this.s.all<ProtectedRow>(C.protected).sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
  }
  private protectedTotal() {
    return this.protectedOrdered().reduce((n, p) => n + p.amount, 0);
  }

  getSettings(): S["Settings"] {
    this.profile();
    return this.settingsResponse(this.requireSettings());
  }

  putSettings(raw: unknown): S["Settings"] {
    this.profile();
    const b = obj(raw);
    const balance = amount(b, "balance", { required: "현재 잔액을 입력해 주세요", min: 0, minMessage: "잔액은 0원 이상이어야 해요" })!;
    let balanceAt: number | null = null;
    if (b.balanceAt !== undefined && b.balanceAt !== null) {
      try {
        balanceAt = parseInstant(b.balanceAt);
      } catch {
        invalid("balanceAt", "입력한 내용을 확인해 주세요");
      }
    }
    const payday = this.day(b, "payday", "수입일을 골라 주세요", "수입일은 1~31일 중에 골라 주세요");
    const incomeAmount = amount(b, "incomeAmount", { required: "예정 수입액을 입력해 주세요", min: 0, minMessage: "수입액은 0원 이상이어야 해요" })!;
    const cardUnpaid = amount(b, "cardUnpaid", { min: 0, minMessage: "카드 미결제액은 0원 이상이어야 해요" }) ?? 0;
    const fixedReq = this.list(b, "fixedExpenses", "고정지출은 30개까지 등록할 수 있어요").map((item, i) => {
      const f = obj(item);
      const p = `fixedExpenses[${i}].`;
      const name = text(f, "name", "고정지출 이름을 입력해 주세요", Number.MAX_SAFE_INTEGER, "", 0);
      if (!name || !name.trim()) invalid(p + "name", "고정지출 이름을 입력해 주세요");
      if (name!.length > 40) invalid(p + "name", "이름은 40자 이하로 입력해 주세요");
      const amt = this.prefixed(p, () => amount(f, "amount", { required: "금액을 입력해 주세요", minMessage: "금액은 1원 이상이어야 해요" })!);
      const day = this.prefixed(p, () => this.day(f, "day", "날짜를 골라 주세요", "날짜는 1~31일 중에 골라 주세요"));
      return { name: name!.trim(), amount: amt, day };
    });
    const protectedReq = this.list(b, "protectedItems", "매달 저축할 돈은 30개까지 등록할 수 있어요").map((item, i) => {
      const f = obj(item);
      const p = `protectedItems[${i}].`;
      const name = text(f, "name", "저축 항목 이름을 입력해 주세요", Number.MAX_SAFE_INTEGER, "", 0);
      if (!name || !name.trim()) invalid(p + "name", "저축 항목 이름을 입력해 주세요");
      if (name!.length > 40) invalid(p + "name", "이름은 40자 이하로 입력해 주세요");
      const amt = this.prefixed(p, () => amount(f, "amount", { required: "금액을 입력해 주세요", minMessage: "금액은 1원 이상이어야 해요" })!);
      return { name: name!.trim(), amount: amt };
    });
    const seedBase = amount(b, "seedBase", { min: 0, minMessage: "모아둔 돈은 0원 이상이어야 해요" });

    const now = this.now();
    let at = balanceAt ?? now;
    if (at > now + 5 * 60_000) invalid("balanceAt", "기준 시각은 지금보다 늦을 수 없어요");
    at = Math.min(at, now);
    const st: Settings = this.settings() ?? {
      balance: 0,
      balanceAt: at,
      payday,
      incomeAmount: 0,
      cardUnpaid: 0,
      updatedAt: now,
      seedBase: 0,
      fixedPostingSince: null,
      dayPreset: "EVEN",
      dayWeights: EVEN,
      dayWeightsChosenAt: null,
      incomePostedOn: null,
    };
    Object.assign(st, { balance, balanceAt: at, payday, incomeAmount, cardUnpaid, updatedAt: now });
    if (seedBase !== null) {
      if (seedBase + this.sumSeed() < 0)
        invalid("seedBase", "시드머니 총액이 0원보다 작아져요. 홈의 시드머니 수정에서 총액을 고쳐 주세요");
      st.seedBase = seedBase;
    }
    this.saveSettings(st);
    for (const f of this.s.all<FixedRow>(C.fixed)) this.s.delete(C.fixed, f.id);
    for (const p of this.s.all<ProtectedRow>(C.protected)) this.s.delete(C.protected, p.id);
    fixedReq.forEach((f, i) => {
      const id = this.s.nextId(C.fixed);
      this.s.put<FixedRow>(C.fixed, id, { id, ...f, sortOrder: i });
    });
    protectedReq.forEach((p, i) => {
      const id = this.s.nextId(C.protected);
      this.s.put<ProtectedRow>(C.protected, id, { id, ...p, sortOrder: i });
    });
    const profile = this.profile();
    this.s.put(C.single, "profile", { ...profile, onboarded: true });
    return this.settingsResponse(st);
  }

  private prefixed<T>(prefix: string, task: () => T): T {
    try {
      return task();
    } catch (e) {
      if (e instanceof LocalError && e.code === "VALIDATION_FAILED") {
        const [field, message] = Object.entries(e.fields)[0] ?? ["", e.message];
        invalid(prefix + field, message);
      }
      throw e;
    }
  }

  private day(b: Body, field: string, required: string, outOfRange: string) {
    const v = b[field];
    if (v === undefined || v === null) invalid(field, required);
    if (!int(v)) invalid(field, "입력한 내용을 확인해 주세요");
    if ((v as number) < 1 || (v as number) > 31) invalid(field, outOfRange);
    return v as number;
  }

  private list(b: Body, field: string, tooMany: string): unknown[] {
    const v = b[field];
    if (v === undefined || v === null) return [];
    if (!Array.isArray(v)) invalid(field, "입력한 내용을 확인해 주세요");
    if (v.length > 30) invalid(field, tooMany);
    return v;
  }

  changeIncome(raw: unknown): S["Settings"] {
    const b = obj(raw);
    const incomeAmount = amount(b, "incomeAmount", { required: "입력한 내용을 확인해 주세요", min: 0, minMessage: "입력한 내용을 확인해 주세요" })!;
    const payday = this.day(b, "payday", "입력한 내용을 확인해 주세요", "입력한 내용을 확인해 주세요");
    const expectedIncomeAmount = amount(b, "expectedIncomeAmount", { required: "입력한 내용을 확인해 주세요", min: 0, minMessage: "입력한 내용을 확인해 주세요" })!;
    const expectedPayday = this.day(b, "expectedPayday", "입력한 내용을 확인해 주세요", "입력한 내용을 확인해 주세요");
    const st = this.requireSettings();
    if (st.incomeAmount === incomeAmount && st.payday === payday) return this.settingsResponse(st);
    if (st.incomeAmount !== expectedIncomeAmount || st.payday !== expectedPayday) fail("BUDGET_INCOME_CHANGED");
    // A new payday does not go back and record paydays up to today (policies §11).
    if (payday !== st.payday) st.incomePostedOn = this.today();
    st.incomeAmount = incomeAmount;
    st.payday = payday;
    st.updatedAt = this.now();
    this.saveSettings(st);
    return this.settingsResponse(st);
  }

  private settingsResponse(st: Settings): S["Settings"] {
    return {
      balance: st.balance,
      balanceAt: formatInstant(st.balanceAt),
      payday: st.payday,
      incomeAmount: st.incomeAmount,
      cardUnpaid: st.cardUnpaid,
      fixedExpenses: this.fixedOrdered().map((f) => ({ id: f.id, name: f.name, amount: f.amount, day: f.day })),
      protectedItems: this.protectedOrdered().map((p) => ({ id: p.id, name: p.name, amount: p.amount })),
      seedBase: st.seedBase,
      updatedAt: formatInstant(st.updatedAt),
    } as S["Settings"];
  }

  // ---- automatic postings (FixedExpensePoster, IncomePoster) ----

  /** Records paydays and fixed expenses that came due. Called before today, history and analysis. */
  postDue(today = this.today()) {
    const st = this.settings();
    if (!st) return;
    this.postIncome(st, today);
    const items = this.fixedOrdered();
    if (items.length === 0) return;
    const now = this.now();
    let from = dateOf(st.balanceAt);
    if (st.fixedPostingSince !== null) {
      const since = dateOf(st.fixedPostingSince);
      from = since > from ? since : from;
    }
    const seen = new Map<string, number>();
    const itemHashes = items.map((f) => {
      const item = f.day + ":" + f.name;
      const n = (seen.get(item) ?? 0) + 1;
      seen.set(item, n);
      return sha256Hex(item + ":" + n).slice(0, 32);
    });
    const allPostings = this.s.all<PostingRow>(C.postings).sort((a, b) => a.id - b.id);
    const existing = allPostings.filter((p) => p.postingKey >= from);
    const posted = new Set(existing.map((p) => p.postingKey));
    const orphans = this.orphans(existing, new Set(itemHashes));
    const taken = new Set(allPostings.map((p) => p.transactionId));
    const start = startOf(from);
    const end = startOf(addDays(today, 1));
    const manual = this.txInRange(start, end).filter((t) => !t.fromFixed && !taken.has(t.id));
    let categoryId: number | null = null;
    items.forEach((f, i) => {
      const hash = itemHashes[i];
      for (let ym = yearMonthOf(from); ym <= yearMonthOf(today); ym = plusMonths(ym, 1)) {
        const d = paydayIn(ym, f.day);
        const key = d + ":" + hash;
        if (d < from || d > today || posted.has(key)) continue;
        posted.add(key);
        const stale = orphans.get(d);
        if (stale && stale.length) {
          this.savePosting(key, stale.shift()!.transactionId, now);
          continue;
        }
        const manualIndex = manual.findIndex(
          (t) => t.type === "EXPENSE" && t.amount === f.amount && t.title === f.name && dateOf(t.occurredAt) === d,
        );
        if (manualIndex >= 0) {
          this.savePosting(key, manual.splice(manualIndex, 1)[0].id, now);
          continue;
        }
        categoryId ??= this.fixedCategory();
        // On the day the balance was entered, keep the posting after the balance time so it is deducted.
        const dayStart = startOf(d);
        const occurredAt = dayStart > st.balanceAt ? dayStart : st.balanceAt + 1;
        const id = this.s.nextId(C.transactions);
        this.s.put<TxRow>(C.transactions, id, {
          id,
          categoryId,
          type: "EXPENSE",
          amount: f.amount,
          title: f.name,
          memo: FIXED_MEMO,
          occurredAt,
          createdAt: now,
          updatedAt: now,
          idempotencyKey: null,
          fromFixed: true,
        });
        this.savePosting(key, id, now);
      }
    });
  }

  private savePosting(postingKey: string, transactionId: number | null, now: number) {
    const id = this.s.nextId(C.postings);
    this.s.put<PostingRow>(C.postings, id, { id, postingKey, transactionId, createdAt: now });
  }

  private orphans(existing: PostingRow[], current: Set<string>) {
    const kept = new Set<number | null>();
    const stale: PostingRow[] = [];
    for (const p of existing) {
      if (current.has(p.postingKey.slice(11))) kept.add(p.transactionId);
      else stale.push(p);
    }
    const byDate = new Map<LocalDate, PostingRow[]>();
    const seenTx = new Set<number | null>();
    for (const p of stale) {
      if (kept.has(p.transactionId) || seenTx.has(p.transactionId)) continue;
      seenTx.add(p.transactionId);
      const d = p.postingKey.slice(0, 10);
      byDate.set(d, [...(byDate.get(d) ?? []), p]);
    }
    return byDate;
  }

  private fixedCategory() {
    const list = this.categoriesOrdered("EXPENSE");
    const found =
      list.find((c) => c.name === FIXED_CATEGORY) ??
      list.find((c) => c.icon === "repeat") ??
      list.find((c) => c.name === EXPENSE_FALLBACK) ??
      list[0];
    return found ? found.id : this.createCategory(EXPENSE_FALLBACK, "EXPENSE", DEFAULT_COLOR, DEFAULT_ICON, null).id;
  }

  private postIncome(st: Settings, today: LocalDate) {
    const due = this.incomeDue(st, today);
    if (due.length === 0) return;
    const now = this.now();
    let categoryId: number | null = null;
    for (const payday of due) {
      const at = startOf(payday);
      const next = startOf(nextPayday(payday, st.payday));
      const recorded = this.txInRange(at, Math.min(next, now)).some(
        (t) => t.type === "INCOME" && t.amount === st.incomeAmount,
      );
      if (!recorded) {
        categoryId ??= this.incomeCategory();
        const id = this.s.nextId(C.transactions);
        this.s.put<TxRow>(C.transactions, id, {
          id,
          categoryId,
          type: "INCOME",
          amount: st.incomeAmount,
          title: INCOME_TITLE,
          memo: INCOME_MEMO,
          occurredAt: at,
          createdAt: now,
          updatedAt: now,
          idempotencyKey: null,
          fromFixed: false,
        });
      }
    }
    st.incomePostedOn = due[due.length - 1];
    this.saveSettings(st);
  }

  /** Paydays to record, oldest first (policies §11). */
  incomeDue(st: Settings, today: LocalDate): LocalDate[] {
    if (st.incomeAmount <= 0) return [];
    let after = dateOf(st.balanceAt);
    const latest = previousPayday(today, st.payday);
    if (st.incomePostedOn === null) return latest > after ? [latest] : [];
    if (st.incomePostedOn > after) after = st.incomePostedOn;
    const list: LocalDate[] = [];
    for (let ym = plusMonths(yearMonthOf(after), -1); ym <= yearMonthOf(today); ym = plusMonths(ym, 1)) {
      const d = incomeDayIn(ym, st.payday);
      if (d > after && d <= today && !list.includes(d)) list.push(d);
    }
    return list;
  }

  private incomeCategory() {
    const list = this.categoriesOrdered("INCOME");
    const found = list.find((c) => c.name === SALARY) ?? list[0];
    return found ? found.id : this.createCategory(INCOME_FALLBACK, "INCOME", DEFAULT_COLOR, "add-circle", null).id;
  }

  // ---- today ----

  todayBudget(): S["Today"] {
    this.profile();
    const today = this.today();
    this.postDue(today);
    const r = this.compute(today, []);
    this.s.put<DailyBudgetRow>(C.dailyBudgets, today, { date: today, dailyBudget: r.dailyBudget });
    const c = this.character(today);
    return { ...r, characterPoints: c.points, characterDelta: c.delta } as S["Today"];
  }

  /** Today's numbers if one more plan were added (no writes). */
  preview(date: LocalDate, amountValue: number): TodayResult {
    return this.compute(this.today(), [{ date, amount: amountValue }]);
  }

  /**
   * AI 메이트 예산 시뮬레이션: the same calculator with a "what if" input, never a write.
   * spendNow = an expense recorded right now; plan = a planned expense (§2 예정 지출 반영);
   * extraProtected = more 매달 저축할 돈. `on` = the date to compute (today or tomorrow).
   */
  simulate(what: { spendNow?: number; plan?: Plan; extraProtected?: number; on?: LocalDate }): TodayResult {
    const now = this.now();
    const extraTx: Tx[] = what.spendNow ? [{ type: "EXPENSE", amount: what.spendNow, occurredAt: now }] : [];
    return this.compute(what.on ?? this.today(), what.plan ? [what.plan] : [], extraTx, what.extraProtected ?? 0);
  }

  private compute(today: LocalDate, extra: Plan[], extraTx: Tx[] = [], extraProtected = 0): TodayResult {
    const st = this.requireSettings();
    const fixed = this.fixedOrdered();
    const weekStartAt = startOf(weekStart(today));
    const since = Math.min(st.balanceAt, weekStartAt);
    const txs = this.s
      .where<TxRow>(C.transactions, (t) => t.occurredAt >= since)
      .map((t) => ({ type: t.type, amount: t.amount, occurredAt: t.occurredAt, fixed: t.fromFixed }) as Tx)
      .concat(extraTx);
    const plans = [...extra, ...this.plansBetween(today, addDays(today, 62)).map((p) => ({ date: p.date, amount: p.amount }))];
    return computeToday(
      {
        balance: st.balance,
        balanceAt: st.balanceAt,
        payday: st.payday,
        cardUnpaid: st.cardUnpaid,
        fixedDays: fixed.map((f) => f.day),
        fixedAmounts: fixed.map((f) => f.amount),
        protectedTotal: this.protectedTotal() + extraProtected,
        transactions: txs,
        hasTransactions: txs.length > 0 || this.s.count(C.transactions) > 0,
        savedSinceBalance: this.movedAfter(st.balanceAt),
        days: this.effectiveDays(st, today),
        plans,
      },
      today,
    );
  }

  // ---- day weights ----

  private effectiveDays(st: Settings, today: LocalDate): DaySetting {
    const stored = this.days(st);
    if (stored.preset !== "RECORD") return stored;
    const monday = weekStart(today);
    if (st.dayWeightsChosenAt !== null && dateOf(st.dayWeightsChosenAt) >= monday) return stored;
    const current = this.recordWeights(monday).weights;
    return current === null ? stored : { preset: "RECORD", weights: current };
  }

  private recordWeights(today: LocalDate) {
    const spent = new Map<LocalDate, number>();
    const from = startOf(addMonths(today, -RECORD_MONTHS));
    this.s.scan<TxRow>(C.transactions, (t) => {
      if (t.occurredAt >= from && t.type === "EXPENSE" && !t.fromFixed) {
        const d = dateOf(t.occurredAt);
        spent.set(d, (spent.get(d) ?? 0) + t.amount);
      }
    });
    return weightsFromRecords(spent, today);
  }

  dayWeights(): S["DayWeights"] {
    const today = this.today();
    const st = this.requireSettings();
    return this.dayWeightsResponse(this.effectiveDays(st, today), this.recordWeights(today));
  }

  putDayWeights(raw: unknown): S["DayWeights"] {
    const b = obj(raw);
    const preset = b.preset;
    if (preset === undefined || preset === null) invalid("preset", "배분 방법을 골라 주세요");
    if (!["EVEN", "RECORD", "WEEKEND", "WEEKDAY", "CUSTOM"].includes(preset as string)) invalid("preset", "입력한 내용을 확인해 주세요");
    let custom: number[] | null = null;
    if (b.weights !== undefined && b.weights !== null) {
      if (!Array.isArray(b.weights) || b.weights.length !== 7) invalid("weights", "요일 7개의 비중이 필요해요");
      (b.weights as unknown[]).forEach((w, i) => {
        if (w === null || w === undefined) invalid(`weights[${i}]`, "비중을 입력해 주세요");
        if (!int(w)) invalid(`weights[${i}]`, "입력한 내용을 확인해 주세요");
        if ((w as number) < WEIGHT_MIN || (w as number) > WEIGHT_MAX) invalid(`weights[${i}]`, "비중은 5~30 사이로 정해 주세요");
      });
      custom = b.weights as number[];
    }
    const today = this.today();
    const st = this.requireSettings();
    const record = this.recordWeights(today);
    let weights: number[];
    if (preset === "CUSTOM") {
      if (!custom) invalid("weights", "요일 7개의 비중이 필요해요");
      weights = [...custom!];
    } else if (preset === "RECORD") {
      if (!record.weights) invalid("preset", "기록이 더 쌓이면 쓸 수 있어요");
      weights = record.weights!;
    } else weights = fixedWeights(preset as Preset)!;
    st.dayPreset = preset as Preset;
    st.dayWeights = weights;
    st.dayWeightsChosenAt = this.now();
    this.saveSettings(st);
    return this.dayWeightsResponse({ preset: preset as Preset, weights }, record);
  }

  private dayWeightsResponse(days: DaySetting, record: ReturnType<typeof weightsFromRecords>): S["DayWeights"] {
    return {
      preset: days.preset,
      weights: days.weights,
      min: WEIGHT_MIN,
      max: WEIGHT_MAX,
      presets: [
        { id: "EVEN", weights: EVEN },
        { id: "RECORD", weights: record.weights },
        { id: "WEEKEND", weights: WEEKEND },
        { id: "WEEKDAY", weights: WEEKDAY },
      ],
      record: {
        from: record.from,
        to: record.to,
        days: record.days,
        weekdays: record.weekdays,
        minDays: MIN_DAYS,
        minWeekdays: MIN_WEEKDAYS,
      },
    } as S["DayWeights"];
  }

  // ---- character ----

  private history() {
    const budgets = this.s
      .all<DailyBudgetRow>(C.dailyBudgets)
      .sort((a, b) => (a.date < b.date ? -1 : 1))
      .map((d) => [d.date, d.dailyBudget] as [LocalDate, number]);
    const spent = new Map<LocalDate, number>();
    if (budgets.length) {
      const from = startOf(budgets[0][0]);
      this.s.scan<TxRow>(C.transactions, (t) => {
        if (t.occurredAt >= from && t.type === "EXPENSE" && !t.fromFixed) {
          const d = dateOf(t.occurredAt);
          spent.set(d, (spent.get(d) ?? 0) + t.amount);
        }
      });
    }
    const attended = new Set(this.coinRows().filter((l) => l.reason === "ATTENDANCE").map((l) => l.refKey));
    return { budgets, spent, attended };
  }

  character(today = this.today()): CharacterResult {
    const h = this.history();
    return characterScore(h.budgets, h.spent, h.attended, today);
  }

  private keptBudget(day: LocalDate) {
    const h = this.history();
    return keptBudget(h.budgets, h.spent, day);
  }

  // ---- seed money (§3) ----

  private sumSeed() {
    return (
      this.s.all<SeedEntryRow>(C.seedEntries).reduce((n, e) => n + e.amount, 0) +
      this.s.all<SeedAdditionRow>(C.seedAdditions).reduce((n, a) => n + a.amount, 0)
    );
  }

  /** Money moved to savings after the balance time (left the account). Corrections are not moves. */
  private movedAfter(since: number) {
    return (
      this.s.all<SeedEntryRow>(C.seedEntries).filter((e) => e.createdAt > since).reduce((n, e) => n + e.amount, 0) +
      this.s
        .all<SeedAdditionRow>(C.seedAdditions)
        .filter((a) => a.createdAt > since && !a.adjustment)
        .reduce((n, a) => n + a.amount, 0)
    );
  }

  seedMoney(): S["SeedMoney"] {
    const today = this.today();
    this.postDue(today);
    return this.seedView(this.requireSettings(), today);
  }

  confirmSeed(raw: unknown): S["SeedMoney"] {
    const b = obj(raw);
    if (b.cycleEnd === undefined || b.cycleEnd === null) invalid("cycleEnd", "반영할 주기를 확인해 주세요");
    const cycleEnd = date(b.cycleEnd, "cycleEnd", "반영할 주기를 확인해 주세요");
    if (b.choice === undefined || b.choice === null) invalid("choice", "반영 방법을 골라 주세요");
    if (!["GOAL", "ALL", "MANUAL", "EXTRA", "ADJUSTMENT"].includes(b.choice as string)) invalid("choice", "입력한 내용을 확인해 주세요");
    const manual = amount(b, "amount", { min: 0, minMessage: "금액은 0원 이상이어야 해요" });
    const today = this.today();
    this.postDue(today);
    const st = this.requireSettings();
    const p = this.pending(st, today);
    if (!p || p.cycleEnd !== cycleEnd) fail("SEED_NOT_PENDING");
    let value: number;
    switch (b.choice as SeedChoice) {
      case "GOAL":
        value = p!.goalAmount;
        break;
      case "ALL":
        value = p!.allAmount;
        break;
      case "MANUAL":
        if (manual === null) invalid("amount", "금액을 입력해 주세요");
        value = manual!;
        break;
      case "EXTRA":
        invalid("choice", "바로 옮기기는 지금 보내기로 해 주세요");
      // falls through (never)
      default:
        invalid("choice", "총액 정정은 시드머니 수정에서 해 주세요");
    }
    const id = this.s.nextId(C.seedEntries);
    this.s.put<SeedEntryRow>(C.seedEntries, id, { id, cycleEnd: p!.cycleEnd, choice: b.choice as SeedChoice, amount: value, createdAt: this.now() });
    return this.seedView(st, today);
  }

  transferSeed(raw: unknown): S["SeedMoney"] {
    const b = obj(raw);
    const value = amount(b, "amount", { required: "금액을 입력해 주세요", minMessage: "1원 이상 입력해 주세요" })!;
    const today = this.today();
    this.postDue(today);
    const st = this.requireSettings();
    const movable = this.movable(st, today);
    if (value > movable) invalid("amount", "지금 보낼 수 있는 돈(" + won(movable) + "원)보다 많이 보낼 수 없어요");
    const id = this.s.nextId(C.seedAdditions);
    this.s.put<SeedAdditionRow>(C.seedAdditions, id, { id, amount: value, adjustment: false, createdAt: this.now() });
    return this.seedView(st, today);
  }

  setSeedBase(raw: unknown): S["SeedMoney"] {
    const b = obj(raw);
    const base = amount(b, "base", { required: "금액을 입력해 주세요", min: 0, minMessage: "금액은 0원 이상이어야 해요" })!;
    const today = this.today();
    this.postDue(today);
    const st = this.requireSettings();
    if (base + this.sumSeed() < 0) invalid("base", "시드머니 총액이 0원보다 작아져요. 시드머니 수정에서 총액을 고쳐 주세요");
    st.seedBase = base;
    st.updatedAt = this.now();
    this.saveSettings(st);
    return this.seedView(st, today);
  }

  setSeedTotal(raw: unknown): S["SeedMoney"] {
    const b = obj(raw);
    const total = amount(b, "total", { required: "금액을 입력해 주세요", min: 0, minMessage: "금액은 0원 이상이어야 해요" })!;
    const today = this.today();
    this.postDue(today);
    const st = this.requireSettings();
    const current = st.seedBase + this.sumSeed();
    if (total !== current) {
      const id = this.s.nextId(C.seedAdditions);
      this.s.put<SeedAdditionRow>(C.seedAdditions, id, { id, amount: total - current, adjustment: true, createdAt: this.now() });
    }
    return this.seedView(st, today);
  }

  /** Savings rows oldest first (cycle entries and direct moves together). */
  seedRows() {
    const rows: { date: LocalDate; choice: SeedChoice; amount: number; createdAt: number; order: number }[] = [];
    let order = 0;
    for (const e of this.s.all<SeedEntryRow>(C.seedEntries).sort((a, b) => (a.cycleEnd < b.cycleEnd ? -1 : a.cycleEnd > b.cycleEnd ? 1 : 0)))
      rows.push({ date: e.cycleEnd, choice: e.choice, amount: e.amount, createdAt: e.createdAt, order: order++ });
    for (const a of this.s.all<SeedAdditionRow>(C.seedAdditions).sort((x, y) => x.createdAt - y.createdAt || x.id - y.id))
      rows.push({ date: dateOf(a.createdAt), choice: a.adjustment ? "ADJUSTMENT" : "EXTRA", amount: a.amount, createdAt: a.createdAt, order: order++ });
    // Stable sort by time, then date (same as the server's comparator).
    rows.sort((a, b) => a.createdAt - b.createdAt || (a.date < b.date ? -1 : a.date > b.date ? 1 : 0) || a.order - b.order);
    return rows;
  }

  private seedView(st: Settings, today: LocalDate): S["SeedMoney"] {
    const list = this.seedRows().reverse();
    const saved = list.reduce((n, r) => n + r.amount, 0);
    return {
      base: st.seedBase,
      saved,
      total: st.seedBase + saved,
      monthlyGoal: this.protectedTotal(),
      movable: this.movable(st, today),
      pending: this.pending(st, today),
      entries: list.slice(0, SEED_ENTRY_LIMIT).map((r) => ({
        cycleEnd: r.date,
        choice: r.choice,
        amount: r.amount,
        createdAt: formatInstant(r.createdAt),
      })),
    } as S["SeedMoney"];
  }

  private movable(st: Settings, today: LocalDate) {
    const plans = this.plansBetween(today, addDays(today, 62)).map((p) => ({ date: p.date, amount: p.amount }));
    const r = this.computeUntil(st, today, this.protectedTotal(), plans);
    const todayPlanned = r.dayPlans.filter((d) => d.date === today).reduce((n, d) => n + d.planned, 0);
    return Math.max(0, r.remaining - todayPlanned);
  }

  private pending(st: Settings, today: LocalDate) {
    const next = nextPayday(today, st.payday);
    const end = today === addDays(next, -1) ? today : addDays(previousPayday(today, st.payday), -1);
    const used = this.s.all<DailyBudgetRow>(C.dailyBudgets).sort((a, b) => (a.date < b.date ? -1 : 1));
    if (used.length === 0 || !(used[0].date < end) || this.s.all<SeedEntryRow>(C.seedEntries).some((e) => e.cycleEnd === end))
      return null;
    const goal = this.protectedTotal();
    return { cycleEnd: end, payday: addDays(end, 1), goalAmount: goal, allAmount: Math.max(0, this.computeUntil(st, end, goal, []).remaining + goal) };
  }

  private computeUntil(st: Settings, end: LocalDate, goal: number, plans: Plan[]) {
    const endExclusive = startOf(addDays(end, 1));
    const txs = this.s
      .where<TxRow>(C.transactions, (t) => t.occurredAt >= st.balanceAt && t.occurredAt < endExclusive)
      .map((t) => ({ type: t.type, amount: t.amount, occurredAt: t.occurredAt, fixed: t.fromFixed }));
    const fixed = this.fixedOrdered();
    return computeToday(
      {
        balance: st.balance,
        balanceAt: st.balanceAt,
        payday: st.payday,
        cardUnpaid: st.cardUnpaid,
        fixedDays: fixed.map((f) => f.day),
        fixedAmounts: fixed.map((f) => f.amount),
        protectedTotal: goal,
        transactions: txs,
        hasTransactions: txs.length > 0,
        savedSinceBalance: this.movedAfter(st.balanceAt),
        days: this.days(st),
        plans,
      },
      end,
    );
  }

  // ---- categories ----

  categoriesOrdered(type?: TxType) {
    return this.s
      .all<CategoryRow>(C.categories)
      .filter((c) => !type || c.type === type)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
  }

  private categoryResponse(c: CategoryRow): S["Category"] {
    return { id: c.id, name: c.name, type: c.type, color: c.color, icon: c.icon, isDefault: c.isDefault } as S["Category"];
  }

  private categoryRef(c: CategoryRow | undefined) {
    return c ? { id: c.id, name: c.name, color: c.color, icon: c.icon } : null;
  }

  private createCategory(name: string, type: TxType, color: string, icon: string, sortOrder: number | null) {
    const id = this.s.nextId(C.categories);
    const order = sortOrder ?? 0;
    return this.s.put<CategoryRow>(C.categories, id, { id, name, type, color, icon, isDefault: false, sortOrder: order, createdAt: this.now() });
  }

  listCategories(type: string | null): S["Category"][] {
    this.profile();
    if (type !== null && type !== "EXPENSE" && type !== "INCOME") invalid("type", "입력한 내용을 확인해 주세요");
    return this.categoriesOrdered((type as TxType) ?? undefined).map((c) => this.categoryResponse(c));
  }

  private validateStyle(b: Body) {
    if (b.color !== undefined && b.color !== null && !(typeof b.color === "string" && /^#[0-9A-Fa-f]{6}$/.test(b.color)))
      invalid("color", "색상 형식을 확인해 주세요");
    if (b.icon !== undefined && b.icon !== null && !(typeof b.icon === "string" && /^[a-z0-9-]{1,40}$/.test(b.icon)))
      invalid("icon", "아이콘 형식을 확인해 주세요");
  }

  addCategory(raw: unknown): S["Category"] {
    this.profile();
    const b = obj(raw);
    const rawName = text(b, "name", "카테고리 이름을 입력해 주세요", 20, "카테고리 이름은 20자 이하로 입력해 주세요")!;
    const type = b.type === undefined || b.type === null ? invalid("type", "지출·수입 중 하나를 골라 주세요") : txType(b.type, "type", "입력한 내용을 확인해 주세요");
    this.validateStyle(b);
    const name = rawName.trim();
    if (!name) invalid("name", "카테고리 이름을 입력해 주세요");
    if (this.categoriesOrdered(type).some((c) => c.name === name)) fail("CATEGORY_DUPLICATE");
    const max = this.categoriesOrdered(type).reduce((m, c) => Math.max(m, c.sortOrder), -1);
    const created = this.createCategory(
      name,
      type,
      typeof b.color === "string" ? b.color.toUpperCase() : DEFAULT_COLOR,
      typeof b.icon === "string" ? b.icon : DEFAULT_ICON,
      max + 1,
    );
    return this.categoryResponse(created);
  }

  updateCategory(id: number, raw: unknown): S["Category"] {
    const b = obj(raw);
    const rawName = text(b, "name", null, 20, "카테고리 이름은 20자 이하로 입력해 주세요");
    this.validateStyle(b);
    const c = this.s.get<CategoryRow>(C.categories, id) ?? fail("NOT_FOUND");
    if (rawName !== null) {
      const name = rawName.trim();
      if (!name) invalid("name", "카테고리 이름을 입력해 주세요");
      if (name !== c.name && this.categoriesOrdered(c.type).some((x) => x.name === name)) fail("CATEGORY_DUPLICATE");
      c.name = name;
    }
    if (typeof b.color === "string") c.color = b.color.toUpperCase();
    if (typeof b.icon === "string") c.icon = b.icon;
    this.s.put(C.categories, c.id, c);
    return this.categoryResponse(c);
  }

  deleteCategory(id: number) {
    const c = this.s.get<CategoryRow>(C.categories, id) ?? fail("NOT_FOUND");
    const txs = this.s.where<TxRow>(C.transactions, (t) => t.categoryId === id);
    const plans = this.s.all<PlanRow>(C.plans).filter((p) => p.categoryId === id);
    if (txs.length === 0 && plans.length === 0) {
      this.s.delete(C.categories, id);
      return;
    }
    const fallbackName = c.type === "EXPENSE" ? EXPENSE_FALLBACK : INCOME_FALLBACK;
    const remaining = this.categoriesOrdered(c.type).filter((x) => x.id !== id);
    let fallback = remaining.find((x) => x.name === fallbackName) ?? remaining[0];
    if (!fallback) fallback = this.createCategory(fallbackName, c.type, DEFAULT_COLOR, DEFAULT_ICON, 0);
    for (const t of txs) this.s.put(C.transactions, t.id, { ...t, categoryId: fallback.id });
    for (const p of plans) this.s.put(C.plans, p.id, { ...p, categoryId: fallback.id });
    this.s.delete(C.categories, id);
  }

  reorderCategories(raw: unknown): S["Category"][] {
    const b = obj(raw);
    const type = txType(b.type, "type", "입력한 내용을 확인해 주세요");
    if (!Array.isArray(b.ids) || b.ids.some((x) => !int(x))) invalid("ids", "입력한 내용을 확인해 주세요");
    const ids = b.ids as number[];
    const current = this.categoriesOrdered(type);
    const expected = new Set(current.map((c) => c.id));
    if (ids.length !== current.length || new Set(ids).size !== ids.length || ids.some((x) => !expected.has(x)))
      invalid("ids", "현재 카테고리 전체를 중복 없이 보내 주세요. 목록을 새로고침해 주세요");
    return ids.map((cid, i) => {
      const c = current.find((x) => x.id === cid)!;
      c.sortOrder = i;
      this.s.put(C.categories, c.id, c);
      return this.categoryResponse(c);
    });
  }

  /** The category with this name, else '기타'·'기타 수입', else the first one; creates the fallback if none. */
  categoryByNameOrFallback(type: TxType, name: string) {
    const list = this.categoriesOrdered(type);
    const fallbackName = type === "EXPENSE" ? EXPENSE_FALLBACK : INCOME_FALLBACK;
    return list.find((c) => c.name === name) ?? list.find((c) => c.name === fallbackName) ?? list[0] ?? this.createCategory(fallbackName, type, DEFAULT_COLOR, DEFAULT_ICON, 0);
  }

  private requireCategory(id: unknown, type: TxType) {
    const c = int(id) ? this.s.get<CategoryRow>(C.categories, id as number) : undefined;
    if (!c) invalid("categoryId", "카테고리를 다시 골라 주세요");
    if (c!.type !== type) invalid("categoryId", "지출·수입에 맞는 카테고리를 골라 주세요");
    return c!;
  }

  // ---- transactions ----

  private txInRange(from: number, toExclusive: number) {
    return this.s
      .where<TxRow>(C.transactions, (t) => t.occurredAt >= from && t.occurredAt < toExclusive)
      .sort((a, b) => b.occurredAt - a.occurredAt || b.id - a.id);
  }

  private txResponse(t: TxRow): S["Transaction"] {
    return {
      id: t.id,
      type: t.type,
      amount: t.amount,
      categoryId: t.categoryId,
      category: this.categoryRef(this.s.get<CategoryRow>(C.categories, t.categoryId)),
      title: t.title,
      memo: t.memo,
      occurredAt: formatInstant(t.occurredAt),
      createdAt: formatInstant(t.createdAt),
      fromFixed: t.fromFixed,
    } as S["Transaction"];
  }

  listTransactions(q: { from: string | null; to: string | null; type?: string | null; categoryId?: string | null }): { items: S["Transaction"][] } {
    this.profile();
    this.postDue();
    const from = date(q.from ?? null, "from", "입력한 내용을 확인해 주세요");
    const to = date(q.to ?? null, "to", "입력한 내용을 확인해 주세요");
    const type = q.type ?? null;
    if (type !== null && type !== "EXPENSE" && type !== "INCOME") invalid("type", "입력한 내용을 확인해 주세요");
    const categoryRaw = q.categoryId ?? null;
    if (categoryRaw !== null && !/^-?\d+$/.test(categoryRaw)) invalid("categoryId", "입력한 내용을 확인해 주세요");
    range(from, to);
    return {
      items: this.txInRange(startOf(from), startOf(addDays(to, 1)))
        .filter((t) => type === null || t.type === type)
        .filter((t) => categoryRaw === null || t.categoryId === Number(categoryRaw))
        .map((t) => this.txResponse(t)),
    };
  }

  getTransaction(id: number): S["Transaction"] {
    return this.txResponse(this.s.get<TxRow>(C.transactions, id) ?? fail("NOT_FOUND"));
  }

  createTransaction(raw: unknown, key?: string): S["Transaction"] {
    this.profile();
    const b = obj(raw);
    const type = b.type === undefined || b.type === null ? invalid("type", "지출·수입 중 하나를 골라 주세요") : txType(b.type, "type", "입력한 내용을 확인해 주세요");
    const value = amount(b, "amount", { required: "금액을 입력해 주세요", minMessage: "금액은 1원 이상이어야 해요" })!;
    if (b.categoryId === undefined || b.categoryId === null) invalid("categoryId", "카테고리를 골라 주세요");
    const title = text(b, "title", "내용을 입력해 주세요", 40, "내용은 40자 이하로 입력해 주세요")!;
    const memo = text(b, "memo", null, 200, "메모는 200자 이하로 입력해 주세요", 0);
    let occurredAt: number | null = null;
    if (b.occurredAt !== undefined && b.occurredAt !== null) {
      try {
        occurredAt = parseInstant(b.occurredAt);
      } catch {
        invalid("occurredAt", "입력한 내용을 확인해 주세요");
      }
    }
    const idem = this.key(key);
    if (idem !== null) {
      const replay = this.s.where<TxRow>(C.transactions, (t) => t.idempotencyKey === idem)[0];
      if (replay) return this.txResponse(replay);
    }
    const category = this.requireCategory(b.categoryId, type);
    const now = this.now();
    const id = this.s.nextId(C.transactions);
    const row: TxRow = {
      id,
      categoryId: category.id,
      type,
      amount: value,
      title: cleanTitle(title),
      memo: cleanMemo(memo),
      occurredAt: occurredAt ?? now,
      createdAt: now,
      updatedAt: now,
      idempotencyKey: idem,
      fromFixed: false,
    };
    this.s.put(C.transactions, id, row);
    return this.txResponse(row);
  }

  private key(key?: string) {
    if (key === undefined || key === null || !key.trim()) return null;
    const k = key.trim();
    if (k.length > 64) invalid("Idempotency-Key", "요청 키가 너무 길어요");
    return k;
  }

  updateTransaction(id: number, raw: unknown): S["Transaction"] {
    const b = obj(raw);
    const type = b.type === undefined || b.type === null ? null : txType(b.type, "type", "입력한 내용을 확인해 주세요");
    const value = amount(b, "amount", { minMessage: "금액은 1원 이상이어야 해요" });
    if (b.categoryId !== undefined && b.categoryId !== null && !int(b.categoryId)) invalid("categoryId", "입력한 내용을 확인해 주세요");
    const title = text(b, "title", null, 40, "내용은 40자 이하로 입력해 주세요");
    const memoSet = Object.prototype.hasOwnProperty.call(b, "memo");
    const memo = text(b, "memo", null, 200, "메모는 200자 이하로 입력해 주세요", 0);
    let occurredAt: number | null = null;
    if (b.occurredAt !== undefined && b.occurredAt !== null) {
      try {
        occurredAt = parseInstant(b.occurredAt);
      } catch {
        invalid("occurredAt", "입력한 내용을 확인해 주세요");
      }
    }
    const t = this.s.get<TxRow>(C.transactions, id) ?? fail("NOT_FOUND");
    const nextType = type ?? t.type;
    const categoryId = (b.categoryId as number | null | undefined) ?? null;
    if (type !== null || categoryId !== null) this.requireCategory(categoryId ?? t.categoryId, nextType);
    if (type !== null) t.type = type;
    if (categoryId !== null) {
      // Moving to another category makes it an ordinary expense.
      if (categoryId !== t.categoryId) t.fromFixed = false;
      t.categoryId = categoryId;
    }
    if (value !== null) t.amount = value;
    if (title !== null) t.title = cleanTitle(title);
    if (memoSet) t.memo = cleanMemo(memo);
    if (occurredAt !== null) t.occurredAt = occurredAt;
    t.updatedAt = this.now();
    this.s.put(C.transactions, t.id, t);
    return this.txResponse(t);
  }

  deleteTransaction(id: number) {
    if (!this.s.delete(C.transactions, id)) fail("NOT_FOUND");
  }

  // ---- analysis ----

  summary(q: { from: string | null; to: string | null }): S["AnalysisSummary"] {
    this.profile();
    this.postDue();
    const from = date(q.from, "from", "입력한 내용을 확인해 주세요");
    const to = date(q.to, "to", "입력한 내용을 확인해 주세요");
    range(from, to);
    const txs = this.txInRange(startOf(from), startOf(addDays(to, 1)));
    const byId = new Map(this.categoriesOrdered().map((c) => [c.id, c]));
    const daily = new Map<LocalDate, [number, number]>();
    for (let d = from; d <= to; d = addDays(d, 1)) daily.set(d, [0, 0]);
    const perCategory = new Map<number, [number, number]>();
    let expenseTotal = 0;
    let incomeTotal = 0;
    let expenseCount = 0;
    for (const t of txs) {
      const day = daily.get(dateOf(t.occurredAt));
      if (t.type === "EXPENSE") {
        expenseTotal += t.amount;
        expenseCount++;
        const c = perCategory.get(t.categoryId) ?? [0, 0];
        c[0] += t.amount;
        c[1]++;
        perCategory.set(t.categoryId, c);
        if (day) day[0] += t.amount;
      } else {
        incomeTotal += t.amount;
        if (day) day[1] += t.amount;
      }
    }
    const shares = [...perCategory].map(([categoryId, [sum, count]]) => {
      const c = byId.get(categoryId);
      return {
        categoryId,
        name: c ? c.name : "기타",
        color: c ? c.color : "#98A2B3",
        icon: c ? c.icon : "pricetag",
        amount: sum,
        count,
        ratio: expenseTotal === 0 ? 0 : ratio(sum, expenseTotal),
      };
    });
    shares.sort((a, b) => b.amount - a.amount);
    return {
      from,
      to,
      expenseTotal,
      incomeTotal,
      expenseCount,
      byCategory: shares,
      daily: [...daily].map(([d, [expense, income]]) => ({ date: d, expense, income })),
    } as S["AnalysisSummary"];
  }

  // ---- planned expenses (§6) ----

  private plansBetween(from: LocalDate, to: LocalDate) {
    return this.s
      .all<PlanRow>(C.plans)
      .filter((p) => p.date >= from && p.date <= to)
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id - b.id));
  }

  private planResponse(p: PlanRow): S["ScheduledExpense"] {
    return {
      id: p.id,
      amount: p.amount,
      categoryId: p.categoryId,
      category: this.categoryRef(this.s.get<CategoryRow>(C.categories, p.categoryId)),
      title: p.title,
      date: p.date,
      createdAt: formatInstant(p.createdAt),
      updatedAt: formatInstant(p.updatedAt),
    } as S["ScheduledExpense"];
  }

  listPlans(q: { from: string | null; to: string | null }): { items: S["ScheduledExpense"][] } {
    const from = date(q.from ?? null, "from", "입력한 내용을 확인해 주세요");
    const to = date(q.to ?? null, "to", "입력한 내용을 확인해 주세요");
    range(from, to);
    return { items: this.plansBetween(from, to).map((p) => this.planResponse(p)) };
  }

  private planInput(raw: unknown) {
    const b = obj(raw);
    const value = amount(b, "amount", { required: "입력한 내용을 확인해 주세요", minMessage: "입력한 내용을 확인해 주세요" })!;
    if (b.categoryId === undefined || b.categoryId === null) invalid("categoryId", "입력한 내용을 확인해 주세요");
    const title = text(b, "title", "입력한 내용을 확인해 주세요", 40, "입력한 내용을 확인해 주세요");
    if (!title || !title.trim()) invalid("title", "입력한 내용을 확인해 주세요");
    if (b.date === undefined || b.date === null) invalid("date", "입력한 내용을 확인해 주세요");
    const d = date(b.date, "date", "입력한 내용을 확인해 주세요");
    return { amount: value, categoryId: b.categoryId, title: title!.trim(), date: d };
  }

  private future(d: LocalDate) {
    if (!(d > this.today())) invalid("date", "내일부터의 날짜를 선택해 주세요");
  }

  createPlan(raw: unknown): S["ScheduledExpense"] {
    this.profile();
    const input = this.planInput(raw);
    this.future(input.date);
    const c = this.requireCategory(input.categoryId, "EXPENSE");
    const now = this.now();
    const id = this.s.nextId(C.plans);
    const row: PlanRow = { id, categoryId: c.id, amount: input.amount, title: input.title, date: input.date, createdAt: now, updatedAt: now };
    this.s.put(C.plans, id, row);
    return this.planResponse(row);
  }

  updatePlan(id: number, raw: unknown): S["ScheduledExpense"] {
    const input = this.planInput(raw);
    const p = this.s.get<PlanRow>(C.plans, id) ?? fail("NOT_FOUND");
    if (input.date !== p.date) this.future(input.date);
    const c = this.requireCategory(input.categoryId, "EXPENSE");
    Object.assign(p, { categoryId: c.id, amount: input.amount, title: input.title, date: input.date, updatedAt: this.now() });
    this.s.put(C.plans, id, p);
    return this.planResponse(p);
  }

  deletePlan(id: number) {
    if (!this.s.delete(C.plans, id)) fail("NOT_FOUND");
  }

  // ---- coins (docs/coin-plan.md) ----

  private wallet(): WalletRow {
    return (
      this.s.get<WalletRow>(C.single, "wallet") ?? {
        balance: 0,
        passiveDate: null,
        passiveStartedAt: null,
        passiveCollected: 0,
        equippedOutfitId: null,
      }
    );
  }
  private saveWallet(w: WalletRow) {
    this.s.put(C.single, "wallet", w);
  }
  private coinRows() {
    return this.s.all<CoinRow>(C.coins).sort((a, b) => a.id - b.id);
  }

  /** Adds a ledger row once per (reason, refKey) and changes the balance. */
  private post(w: WalletRow, reason: CoinReason, refKey: string, value: number, shown: boolean) {
    if (this.coinRows().some((l) => l.reason === reason && l.refKey === refKey)) return false;
    const now = this.now();
    const id = this.s.nextId(C.coins);
    this.s.put<CoinRow>(C.coins, id, { id, reason, refKey, amount: value, notifiedAt: shown ? now : null, createdAt: now });
    w.balance += value;
    this.saveWallet(w);
    return true;
  }

  private startedToday(w: WalletRow) {
    return w.passiveDate === this.today() && w.passiveStartedAt !== null;
  }
  private accrued(w: WalletRow) {
    if (!this.startedToday(w)) return 0;
    const hours = Math.floor((this.now() - w.passiveStartedAt!) / PASSIVE_EVERY);
    return Math.min(PASSIVE_LIMIT, Math.max(0, hours));
  }
  private collectedToday(w: WalletRow) {
    return this.startedToday(w) ? w.passiveCollected : 0;
  }
  private nextAt(w: WalletRow, accrued: number) {
    if (!this.startedToday(w) || accrued >= PASSIVE_LIMIT) return null;
    const next = w.passiveStartedAt! + PASSIVE_EVERY * (accrued + 1);
    const midnight = startOf(addDays(this.today(), 1));
    return next < midnight ? formatInstant(next) : null;
  }
  private adsToday() {
    const from = startOf(this.today());
    return this.coinRows().filter((l) => l.reason === "AD_REWARD" && l.createdAt >= from).length;
  }

  private walletView(w: WalletRow): S["Wallet"] {
    const accrued = this.accrued(w);
    const collected = this.collectedToday(w);
    return {
      balance: w.balance,
      passive: { collectable: accrued - collected, collectedToday: collected, dailyLimit: PASSIVE_LIMIT, nextAt: this.nextAt(w, accrued) },
      ad: { rewardedToday: this.adsToday(), dailyLimit: AD_DAILY_LIMIT, reward: AD_REWARD },
      equippedOutfitId: w.equippedOutfitId,
    } as S["Wallet"];
  }

  private reward(l: CoinRow) {
    return {
      id: l.id,
      reason: l.reason,
      amount: l.amount,
      refDate: l.reason === "BUDGET_BONUS" ? l.refKey : null,
      createdAt: formatInstant(l.createdAt),
    };
  }

  checkIn() {
    this.profile();
    const today = this.today();
    const w = this.wallet();
    if (w.passiveDate !== today) {
      w.passiveDate = today;
      w.passiveStartedAt = this.now();
      w.passiveCollected = 0;
      this.saveWallet(w);
      const yesterday = addDays(today, -1);
      if (this.keptBudget(yesterday)) this.post(w, "BUDGET_BONUS", yesterday, BUDGET_BONUS, false);
    }
    const unnotified = this.coinRows().filter((l) => l.notifiedAt === null);
    const old = unnotified.filter((l) => l.reason === "SIGNUP_GIFT" && l.amount === 200);
    for (const l of old) this.s.put(C.coins, l.id, { ...l, notifiedAt: this.now() });
    const rewards = unnotified.filter((l) => !old.includes(l)).map((l) => this.reward(l));
    return { wallet: this.walletView(this.wallet()), rewards };
  }

  ack(raw: unknown) {
    const b = raw && typeof raw === "object" ? (raw as Body) : {};
    const ids = Array.isArray(b.ids) ? (b.ids as unknown[]) : [];
    for (const id of ids) {
      const l = int(id) ? this.s.get<CoinRow>(C.coins, id as number) : undefined;
      if (l && l.notifiedAt === null) this.s.put(C.coins, l.id, { ...l, notifiedAt: this.now() });
    }
  }

  walletResponse() {
    return this.walletView(this.wallet());
  }

  collect() {
    const w = this.wallet();
    const accrued = this.accrued(w);
    const collectable = accrued - this.collectedToday(w);
    if (collectable <= 0) return { collected: 0, wallet: this.walletView(w) };
    this.post(w, "PASSIVE", this.today() + "#" + accrued, collectable, true);
    w.passiveCollected = accrued;
    this.saveWallet(w);
    return { collected: collectable, wallet: this.walletView(w) };
  }

  /**
   * Rewarded ad watched to the end. The server used to wait for Google's verification; on the device the ad SDK's
   * reward event is the proof. Same limits: once per id, three a day.
   */
  rewardAd(raw: unknown) {
    const b = obj(raw);
    if (typeof b.requestId !== "string" || !/^[A-Za-z0-9-]{8,40}$/.test(b.requestId)) invalid("requestId", "요청 id를 확인해 주세요");
    const w = this.wallet();
    const rewarded = this.adsToday() < AD_DAILY_LIMIT && this.post(w, "AD_REWARD", b.requestId as string, AD_REWARD, true);
    return { rewarded, wallet: this.walletView(this.wallet()) };
  }

  adBonus(raw: unknown) {
    const b = obj(raw);
    if (typeof b.requestId !== "string" || !b.requestId.trim()) invalid("requestId", "요청 id를 확인해 주세요");
    if (!/^[A-Za-z0-9-]{8,40}$/.test(b.requestId as string)) invalid("requestId", "요청 id를 확인해 주세요");
    if (b.watchedSeconds === undefined || b.watchedSeconds === null) invalid("watchedSeconds", "시청 시간을 확인해 주세요");
    if (!int(b.watchedSeconds) || (b.watchedSeconds as number) < 0 || (b.watchedSeconds as number) > 3600)
      invalid("watchedSeconds", "시청 시간을 확인해 주세요");
    const seconds = b.watchedSeconds as number;
    const bonus = seconds >= 30 ? 10 : seconds >= 15 ? 5 : 0;
    const w = this.wallet();
    const requestId = b.requestId as string;
    const already = this.coinRows().some((l) => l.reason === "AD_BONUS" && l.refKey === requestId);
    if (!already) {
      const rewarded = this.adsToday();
      const from = startOf(this.today());
      const claimed = this.coinRows().filter((l) => l.reason === "AD_BONUS" && l.createdAt >= from).length;
      if (rewarded === 0 || claimed >= rewarded) fail("AD_NOT_REWARDED");
      if (bonus > 0) this.post(w, "AD_BONUS", requestId, bonus, true);
    }
    return { reward: AD_REWARD, bonus, total: AD_REWARD + bonus, wallet: this.walletView(this.wallet()) };
  }

  private attendanceView(today: LocalDate): S["Attendance"] {
    const keys = this.coinRows().filter((l) => l.reason === "ATTENDANCE").map((l) => l.refKey);
    const checkedToday = keys.includes(today);
    const total = keys.length;
    const next = checkedToday ? total : total + 1;
    const costume = next === ATTENDANCE_CYCLE && (checkedToday || !this.s.get(C.outfits, ATTENDANCE_OUTFIT));
    return { today, total, checkedToday, todayReward: attendanceReward(next), todayOutfitId: costume ? ATTENDANCE_OUTFIT : null } as S["Attendance"];
  }

  attendance() {
    this.profile();
    return this.attendanceView(this.today());
  }

  attend() {
    this.profile();
    const today = this.today();
    const w = this.wallet();
    const before = this.attendanceView(today);
    if (before.checkedToday) return { rewarded: 0, outfitId: null, attendance: before, wallet: this.walletView(w) };
    this.post(w, "ATTENDANCE", today, before.todayReward, true);
    const outfit = before.todayOutfitId ?? null;
    if (outfit) this.s.put<OwnedOutfitRow>(C.outfits, outfit, { outfitId: outfit, acquiredAt: this.now() });
    return { rewarded: before.todayReward, outfitId: outfit, attendance: this.attendanceView(today), wallet: this.walletView(this.wallet()) };
  }

  coinLedger(q: Query) {
    const beforeRaw = q.get("before");
    const limitRaw = q.get("limit");
    if (beforeRaw !== null && !/^\d+$/.test(beforeRaw)) invalid("before", "입력한 내용을 확인해 주세요");
    if (limitRaw !== null && !/^-?\d+$/.test(limitRaw)) invalid("limit", "입력한 내용을 확인해 주세요");
    const limit = limitRaw === null ? 30 : Number(limitRaw);
    if (limit < 1 || limit > LEDGER_MAX_LIMIT) invalid("limit", "limit은 1~" + LEDGER_MAX_LIMIT + " 사이로 보내 주세요");
    const before = beforeRaw === null ? Number.MAX_SAFE_INTEGER : Number(beforeRaw);
    const rows = this.coinRows()
      .filter((l) => l.id < before)
      .reverse()
      .slice(0, limit + 1);
    const items = rows.slice(0, limit).map((l) => ({
      id: l.id,
      reason: l.reason,
      amount: l.amount,
      refDate: l.reason === "BUDGET_BONUS" ? l.refKey : null,
      outfitId: l.reason === "PURCHASE" ? l.refKey : null,
      createdAt: formatInstant(l.createdAt),
    }));
    return { items, nextBefore: rows.length > limit ? items[items.length - 1].id : null };
  }

  // ---- outfits ----

  private peakLevel() {
    return Math.max(this.profile().legacyPeakLevel ?? 0, characterLevel(this.character().peak));
  }

  private outfitList(): S["OutfitList"] {
    const w = this.wallet();
    const peak = this.peakLevel();
    const bought = new Set(this.s.all<OwnedOutfitRow>(C.outfits).map((o) => o.outfitId));
    const equipped = w.equippedOutfitId ?? DEFAULT_OUTFIT;
    const items = OUTFITS.filter((o) => o.active || bought.has(o.id) || o.id === ATTENDANCE_OUTFIT).map((o) => ({
      id: o.id,
      name: o.name,
      price: o.price,
      unlockLevel: o.unlockLevel,
      owned: (o.active && o.unlockLevel !== null && o.unlockLevel <= peak) || bought.has(o.id),
      equipped: o.id === equipped,
    }));
    return { balance: w.balance, equippedOutfitId: w.equippedOutfitId, peakLevel: peak, items } as S["OutfitList"];
  }

  outfits() {
    this.profile();
    return this.outfitList();
  }

  purchase(outfitId: string) {
    const w = this.wallet();
    const o = OUTFITS.find((x) => x.id === outfitId && x.price !== null && x.active);
    if (!o) fail("OUTFIT_NOT_FOR_SALE");
    if (this.s.get(C.outfits, o!.id)) fail("OUTFIT_OWNED");
    if (w.balance < o!.price!) fail("COINS_NOT_ENOUGH");
    if (!this.post(w, "PURCHASE", o!.id, -o!.price!, true)) fail("OUTFIT_OWNED");
    this.s.put<OwnedOutfitRow>(C.outfits, o!.id, { outfitId: o!.id, acquiredAt: this.now() });
    return this.outfitList();
  }

  equip(raw: unknown) {
    const b = raw && typeof raw === "object" ? (raw as Body) : {};
    const outfitId = typeof b.outfitId === "string" ? b.outfitId : null;
    const w = this.wallet();
    if (outfitId !== null) {
      const o = OUTFITS.find((x) => x.id === outfitId) ?? fail("OUTFIT_LOCKED");
      const owned = (o.active && o.unlockLevel !== null && o.unlockLevel <= this.peakLevel()) || !!this.s.get(C.outfits, o.id);
      if (!owned) fail("OUTFIT_LOCKED");
    }
    w.equippedOutfitId = outfitId;
    this.saveWallet(w);
    return this.outfitList();
  }
}

function cleanTitle(title: string) {
  const t = title.trim();
  if (!t) invalid("title", "내용을 입력해 주세요");
  return t;
}
function cleanMemo(memo: string | null) {
  if (memo === null) return null;
  const t = memo.trim();
  return t ? t : null;
}
/** amount / total rounded half-up to 3 decimals (the server's BigDecimal ratio). */
function ratio(part: number, total: number) {
  const scaled = (BigInt(part) * 1000n * 2n + BigInt(total)) / (2n * BigInt(total));
  return Number(scaled) / 1000;
}
/** Cumulative attendance: 3rd day of a cycle 10, first 7th day only the costume, later 7th days 30, others 5. */
export function attendanceReward(n: number) {
  const day = ((n - 1) % ATTENDANCE_CYCLE) + 1;
  if (day === 3) return 10;
  if (day === ATTENDANCE_CYCLE) return n === ATTENDANCE_CYCLE ? 0 : 30;
  return ATTENDANCE_REWARD;
}
