import { store } from "@/local";
import { merchantCategory } from "@/local/insights";
import { useEffect, useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { api, sessionGeneration } from "../api/client";
import { useSession } from "../Session";
import type { Category, Transaction } from "../types";
import {
  mutatePaymentCollection,
  paymentNative,
  type CollectionStatus,
} from "./native";
import {
  importPaymentNotices,
  pickExpenseCategory,
  paymentIdempotencyKey,
  type PaymentBody,
  type PaymentProblem,
} from "./process";
import { extraPaymentSources } from "./sources";

type State = {
  owner?: string;
  status?: CollectionStatus;
  problems: PaymentProblem[];
  error?: unknown;
  busy: boolean;
  saved: number;
};
let state: State = { problems: [], busy: false, saved: 0 };
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
function update(next: Partial<State>) {
  state = { ...state, ...next };
  listeners.forEach((listener) => listener());
}
let queue: Promise<unknown> = Promise.resolve();
let refresh: (() => void) | undefined;
let importRevision = 0;
let rejected = new Map<string, string>();
export function interruptPaymentImport() {
  importRevision++;
}
export const refreshPaymentImport = () => refresh?.();
export function usePaymentImportState() {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => state,
  );
}

/** The Android collector queues notices between launches. The active session writes to the device ledger. */
export function useAutomaticPaymentImport() {
  const session = useSession();
  const owner = session.user && (session.user.onboarded || session.recording) ? String(session.user.id) : undefined;
  const generation = sessionGeneration();
  useEffect(() => {
    const native = paymentNative;
    if (!native || !owner) {
      update({
        owner,
        status: undefined,
        problems: [],
        error: undefined,
        busy: false,
        saved: 0,
      });
      return;
    }
    rejected = new Map();
    // 검증한 파서가 있는 카드 앱만 네이티브 수집 대상으로 알린다(원격 업데이트로 카드사를 하나씩 더한다)
    void native.setSources?.(extraPaymentSources()).catch(() => {});
    let alive = true;
    let requested = false;
    let tryReconnect = true;
    const sessionCurrent = () =>
      alive &&
      generation === sessionGeneration() &&
      AppState.currentState === "active";
    update({
      owner,
      status: undefined,
      problems: [],
      error: undefined,
      busy: false,
      saved: 0,
    });
    const run = async () => {
      if (!sessionCurrent()) return;
      const started = importRevision;
      const current = () => sessionCurrent() && started === importRevision;
      update({ busy: true, error: undefined });
      try {
        const status = await native.status(owner);
        if (!current()) return;
        update({ status });
        if (!status.enabled || !status.allowed) {
          update({ problems: [] });
          return;
        }
        if (!status.connected && tryReconnect && native.reconnect) {
          tryReconnect = false;
          // 이미 모인 거래는 Android 재연결의 성공 여부와 관계없이 처리한다.
          await mutatePaymentCollection(() => native.reconnect!(owner), current).catch(() => {});
          if (!current()) return;
        }
        const notices = await native.pending(owner);
        let categories: Category[] | undefined;
        const result = await importPaymentNotices(notices, {
          review: status.review,
          recentExpenses: async (from, to) =>
            (await api<{ items: Transaction[] }>(`/transactions?from=${from}&to=${to}`)).items,
          current,
          category: async (title) => {
            categories ??= await api<Category[]>("/categories?type=EXPENSE");
            const remembered = await store.run(s => merchantCategory(s, title));
            return categories.find(c => c.id === remembered)?.id ?? pickExpenseCategory(categories, title);
          },
          existing: async (date) =>
            (
              await api<{ items: Transaction[] }>(
                `/transactions?from=${date}&to=${date}`,
              )
            ).items,
          prepare: async (id, body) =>
            JSON.parse(
              await mutatePaymentCollection(
                () => native.prepare(owner, id, JSON.stringify(body)),
                current,
              ),
            ) as PaymentBody,
          save: async (id, body) => {
            await api("/transactions", {
              method: "POST",
              key: paymentIdempotencyKey(id),
              body,
            });
            if (current()) session.invalidate();
          },
          rejected,
          acknowledge: async (id) => {
            await mutatePaymentCollection(
              () => native.acknowledge(owner, id),
              current,
            );
          },
        });
        if (!current()) return;
        const nextStatus = await native.status(owner);
        if (!current()) return;
        update({
          problems: result.problems,
          saved: state.saved + result.saved,
          status: nextStatus,
        });
      } catch (error) {
        if (current()) update({ error });
      } finally {
        if (alive) update({ busy: false });
      }
    };
    const request = () => {
      if (requested || !sessionCurrent()) return;
      requested = true;
      queue = queue
        .catch(() => {})
        .then(async () => {
          requested = false;
          await run();
        });
    };
    refresh = request;
    const app = AppState.addEventListener("change", (value) => {
      if (value === "active") {
        tryReconnect = true;
        request();
      }
    });
    const receipt = native.addListener("onChange", request);
    const timer = setInterval(request, 30000);
    request();
    return () => {
      alive = false;
      clearInterval(timer);
      app.remove();
      receipt.remove();
      if (refresh === request) refresh = undefined;
    };
    // The session callbacks change on each render. Work belongs to the account and generation captured above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [owner, generation]);
}
