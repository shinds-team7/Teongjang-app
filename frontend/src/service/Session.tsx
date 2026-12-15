// The device's ledger profile. There is no account or login since 3.0: the app opens straight into the
// ledger stored on this device. `reset` deletes every record on the device (the old "delete account").
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { importRows, type Change } from "@/local";
import { api, bumpSession, sessionGeneration } from "./api/client";
import { writeStorage } from "./storage";
import type { User } from "./types";
import { clearBudgetNotification } from "./budgetNotification";
import { hideWidget } from "./widgetNative";
import { clearPending } from "./receiptImport/store";
import { cancelEntryReminder } from "./entryReminder";
import { clearInbox } from "./inboxStore";
import { cancelSeedReminder } from "./seedReminder";
import { clearPaymentNotifications } from "./paymentNotifications/native";
type Session = {
  user: User | null;
  ready: boolean;
  error: unknown;
  revision: number;
  /** Deletes every record on this device and starts over. */
  clear: () => Promise<void>;
  /** Replaces every record with rows from a verified backup file. */
  restore: (rows: Change[]) => Promise<void>;
  refreshUser: () => Promise<void>;
  retry: () => void;
  invalidate: () => void;
};
const Ctx = createContext<Session | null>(null);
export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<unknown>();
  const [revision, bump] = useState(0);
  const [attempt, retryAttempt] = useState(0);
  const userId = useRef<number | null>(null);
  const refreshUser = useCallback(async () => {
    const started = sessionGeneration();
    const value = await api<User>("/me");
    if (started !== sessionGeneration()) return;
    userId.current = value.id;
    setUser(value);
  }, []);
  useEffect(() => {
    let alive = true;
    (async () => {
      // 2.x kept a login token here; 3.0 has no account, so drop it once (it is no longer used anywhere).
      await writeStorage("flexable.service.token", null).catch(() => {});
      try {
        const value = await api<User>("/me");
        if (!alive) return;
        userId.current = value.id;
        setUser(value);
        setError(undefined);
      } catch (e) {
        if (alive) setError(e);
      } finally {
        if (alive) setReady(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, [attempt]);
  const clear = useCallback(async () => {
    const id = userId.current;
    bumpSession();
    clearPending();
    await clearPaymentNotifications();
    if (id !== null) await writeStorage(`flexable.service.draft.${id}`, null);
    await cancelSeedReminder().catch(() => {});
    await cancelEntryReminder();
    await clearBudgetNotification();
    await hideWidget();
    if (id !== null) await clearInbox(id).catch(() => {});
    await api("/me", { method: "DELETE" });
    const value = await api<User>("/me");
    userId.current = value.id;
    setUser(value);
    bump((x) => x + 1);
  }, []);
  const restore = useCallback(async (rows: Change[]) => {
    bumpSession();
    clearPending();
    await importRows(rows);
    const value = await api<User>("/me");
    userId.current = value.id;
    setUser(value);
    bump((x) => x + 1);
  }, []);
  return (
    <Ctx.Provider
      value={{
        user,
        ready,
        error,
        revision,
        clear,
        restore,
        refreshUser,
        retry: () => {
          setReady(false);
          setError(undefined);
          retryAttempt((x) => x + 1);
        },
        invalidate: () => bump((x) => x + 1),
      }}
    >
      {children}
    </Ctx.Provider>
  );
}
export function useSession() {
  const value = useContext(Ctx);
  if (!value) throw new Error("SessionProvider missing");
  return value;
}
