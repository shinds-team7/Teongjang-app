import { createRouter } from "@/local/router";
import { MemoryPersistence, Store } from "@/local/store";
import type { Data } from "./answer";
import { evaluationToday } from "./evaluationCases";
import type { Cat } from "./intent";

export const profiles = [
  "미설정",
  "여유",
  "잔액 없음",
  "내일 수입",
  "예정 지출",
  "고정비",
  "카드 미납",
  "주말 가중",
  "오늘 초과",
  "지난달 기록",
];

export async function evaluationLedger(profile: string) {
  const store = new Store(new MemoryPersistence());
  let clock = Date.parse(evaluationToday + "T08:00:00+09:00");
  const { handle, ledger } = createRouter(store, () => clock);
  const categories = await handle<Cat[]>("/categories");
  const categoryId = categories.find((c) => c.name === "식비")!.id;
  if (profile !== "미설정") {
    await handle("/budget/settings", {
      method: "PUT",
      body: {
        balance: profile === "잔액 없음" ? 0 : profile === "여유" ? 1000000 : 70000,
        payday: profile === "내일 수입" ? 22 : 28,
        incomeAmount: 0,
        cardUnpaid: profile === "카드 미납" ? 80000 : 0,
        seedBase: 0,
        fixedExpenses: profile === "고정비" ? [{ name: "통신비", amount: 14000, day: 24 }] : [],
        protectedItems: [],
      },
    });
  }
  clock += 4 * 3600000;
  if (profile === "예정 지출")
    await handle("/scheduled-expenses", {
      method: "POST",
      body: {
        title: "외식",
        date: "2026-12-25",
        categoryId,
        amount: 35000,
      },
    });
  if (profile === "주말 가중") await handle("/budget/day-weights", { method: "PUT", body: { preset: "WEEKEND" } });
  if (profile === "오늘 초과" || profile === "지난달 기록")
    await handle("/transactions", {
      method: "POST",
      body: {
        type: "EXPENSE",
        title: "점심",
        categoryId,
        amount: 15000,
        occurredAt: (profile === "오늘 초과" ? evaluationToday : "2026-11-30") + "T11:00:00+09:00",
      },
    });
  const data: Data = {
    run: (fn) => store.run((s) => fn(s, ledger)),
    today: () => (profile === "미설정" ? Promise.resolve(null) : handle("/budget/today")),
  };
  await data.today();
  return { data, categories, store };
}
