// Routes the app's API paths ("/budget/today", "/transactions?from=…") to the on-device ledger.
// The screens keep calling api() with the same paths and bodies they used with the server.
import { LocalError } from "./errors";
import { Ledger } from "./ledger";
import type { Store } from "./store";
import { Query } from "./query";

export type LocalRequest = { method?: string; body?: unknown; key?: string };
/** Features that need a server and are paused in this version (AI mate, PDF statements). */
export const PAUSED = ["/chat/messages", "/transactions/statement-import"];

export function createRouter(store: Store, clock: () => number = Date.now) {
  return bindRouter(store, new Ledger(store, clock));
}

export function bindRouter(store: Store, ledger: Ledger) {

  function route(method: string, path: string, q: Query, req: LocalRequest): unknown {
    const id = (re: RegExp) => {
      const m = path.match(re);
      return m ? Number(m[1]) : null;
    };
    const is = (m: string, p: string) => method === m && path === p;
    if (PAUSED.includes(path)) throw new LocalError("UPDATING");

    if (is("GET", "/me")) return ledger.me();
    if (is("DELETE", "/me")) return { wipe: true };

    if (is("GET", "/budget/settings")) return ledger.getSettings();
    if (is("PUT", "/budget/settings")) return ledger.putSettings(req.body);
    if (is("PATCH", "/budget/settings/income")) return ledger.changeIncome(req.body);
    if (is("GET", "/budget/today")) return ledger.todayBudget();
    if (is("GET", "/budget/day-weights")) return ledger.dayWeights();
    if (is("PUT", "/budget/day-weights")) return ledger.putDayWeights(req.body);
    if (is("GET", "/budget/seed-money")) return ledger.seedMoney();
    if (is("POST", "/budget/seed-money/entries")) return ledger.confirmSeed(req.body);
    if (is("POST", "/budget/seed-money/transfers")) return ledger.transferSeed(req.body);
    if (is("PUT", "/budget/seed-money/base")) return ledger.setSeedBase(req.body);
    if (is("PUT", "/budget/seed-money/total")) return ledger.setSeedTotal(req.body);

    if (is("GET", "/categories")) return ledger.listCategories(q.get("type"));
    if (is("POST", "/categories")) return ledger.addCategory(req.body);
    if (is("PUT", "/categories/order")) return ledger.reorderCategories(req.body);
    const categoryId = id(/^\/categories\/(\d+)$/);
    if (categoryId !== null && method === "PATCH") return ledger.updateCategory(categoryId, req.body);
    if (categoryId !== null && method === "DELETE") return ledger.deleteCategory(categoryId);

    if (is("GET", "/scheduled-expenses")) return ledger.listPlans({ from: q.get("from"), to: q.get("to") });
    if (is("POST", "/scheduled-expenses")) return ledger.createPlan(req.body);
    const planId = id(/^\/scheduled-expenses\/(\d+)$/);
    if (planId !== null && method === "PUT") return ledger.updatePlan(planId, req.body);
    if (planId !== null && method === "DELETE") return ledger.deletePlan(planId);

    if (is("GET", "/transactions")) return ledger.listTransactions({
      from: q.get("from"), to: q.get("to"), type: q.get("type"), categoryId: q.get("categoryId"),
    });
    if (is("POST", "/transactions")) return ledger.createTransaction(req.body, req.key);
    const txId = id(/^\/transactions\/(\d+)$/);
    if (txId !== null && method === "GET") return ledger.getTransaction(txId);
    if (txId !== null && method === "PATCH") return ledger.updateTransaction(txId, req.body);
    if (txId !== null && method === "DELETE") return ledger.deleteTransaction(txId);

    if (is("GET", "/analysis/summary")) return ledger.summary({ from: q.get("from"), to: q.get("to") });

    if (is("POST", "/coins/check-in")) return ledger.checkIn();
    if (is("POST", "/coins/rewards/ack")) return ledger.ack(req.body);
    if (is("GET", "/coins")) return ledger.walletResponse();
    if (is("POST", "/coins/collect")) return ledger.collect();
    if (is("GET", "/coins/attendance")) return ledger.attendance();
    if (is("POST", "/coins/attendance")) return ledger.attend();
    if (is("POST", "/coins/ad-reward")) return ledger.rewardAd(req.body);
    if (is("POST", "/coins/ad-bonus")) return ledger.adBonus(req.body);
    if (is("GET", "/coins/ledger")) return ledger.coinLedger(q);

    if (is("GET", "/outfits")) return ledger.outfits();
    const purchase = path.match(/^\/outfits\/([A-Za-z0-9-]{1,40})\/purchase$/);
    if (purchase && method === "POST") return ledger.purchase(purchase[1]);
    if (is("PUT", "/outfits/equipped")) return ledger.equip(req.body);

    throw new LocalError("NOT_FOUND");
  }

  /** Handles one request. Resolves with the response body (undefined for "no content"). */
  async function handle<T>(fullPath: string, req: LocalRequest = {}): Promise<T> {
    const method = (req.method ?? "GET").toUpperCase();
    const [path, query = ""] = fullPath.split("?");
    const result = await store.run(() => route(method, path, new Query(query), req));
    if (result && typeof result === "object" && (result as { wipe?: boolean }).wipe) {
      await store.wipe();
      return undefined as T;
    }
    return (result === undefined ? undefined : JSON.parse(JSON.stringify(result))) as T;
  }

  return { handle, ledger };
}
