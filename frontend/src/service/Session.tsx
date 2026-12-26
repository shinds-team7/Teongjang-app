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
import { recordsOnly, beginRecords, importLegacyRows, importRows, ledgerIsEmpty, type Change } from "@/local";
import { clearBackupSchedule, runBackupIfDue } from "./backupSchedule";
import { AppState, Platform } from "react-native";
import { getProfile, wipeRecords } from "./profile";
import { bumpSession, sessionGeneration } from "./api/client";
import { writeStorage } from "./storage";
import { forgetLegacyToken, moveLegacyAccount, type LegacyResult } from "./legacyMigration";
import { WEB_APP_ENABLED } from "./WebPublicOnly";
import type { User } from "./types";
import { clearBudgetNotification } from "./budgetNotification";
import { clearPending } from "./receiptImport/store";
import { cancelEntryReminder } from "./entryReminder";
import { clearInbox } from "./inboxStore";
import { cancelSeedReminder } from "./seedReminder";
import { clearPaymentNotifications } from "./paymentNotifications/native";
type Session = {
  user: User | null;
  ready: boolean;
  recording: boolean;
  startRecording: () => Promise<void>;
  error: unknown;
  /** The one-time 2.x account move at start ("failed": the old server could not be read; tried again on retry). */
  legacy: LegacyResult;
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
  const [recording, setRecording] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<unknown>();
  const [revision, bump] = useState(0);
  const [attempt, retryAttempt] = useState(0);
  const [legacy, setLegacy] = useState<LegacyResult>("none");
  const userId = useRef<number | null>(null);
  const refreshUser = useCallback(async () => {
    const started = sessionGeneration();
    const value = await getProfile();
    if (started !== sessionGeneration()) return;
    userId.current = value.id;
    setUser(value);
  }, []);
  useEffect(() => {
    let alive = true;
    (async () => {
      // The public website (no web app) never opens a ledger in the browser.
      if (Platform.OS === "web" && !WEB_APP_ENABLED) {
        if (alive) setReady(true);
        return;
      }
      // 2.x kept a login token here. On the phone, 3.0 uses it once to move that account into this device.
      if (Platform.OS === "web") await forgetLegacyToken();
      else {
        const result = await moveLegacyAccount({
          ledgerIsEmpty,
          replace: importLegacyRows,
        }).catch((): LegacyResult => "failed");
        if (alive) setLegacy(result);
      }
      try {
        const value = await getProfile();
        const started = await recordsOnly();
        if (!alive) return;
        setRecording(started);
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
  useEffect(() => {
    if (!ready || !user || Platform.OS !== "android") return;
    const check = () => void runBackupIfDue().catch(() => {});
    check();
    const listener = AppState.addEventListener("change", state => { if (state === "active") check(); });
    return () => listener.remove();
  }, [ready, user]);
  const clear = useCallback(async () => {
    const id = userId.current;
    bumpSession();
    clearPending();
    await clearPaymentNotifications();
    await clearBackupSchedule();
    if (id !== null) await writeStorage(`flexable.service.draft.${id}`, null);
    await cancelSeedReminder().catch(() => {});
    await cancelEntryReminder();
    await clearBudgetNotification();
    if (id !== null) await clearInbox(id).catch(() => {});
    await wipeRecords();
    setRecording(false);
    await writeStorage("mate.anniversaries", null);
    await writeStorage("flexable.lastBackup", null).catch(() => {});
    const value = await getProfile();
    userId.current = value.id;
    setUser(value);
    bump((x) => x + 1);
  }, []);
  const restore = useCallback(async (rows: Change[]) => {
    bumpSession();
    clearPending();
    await clearPaymentNotifications();
    await clearBackupSchedule(false);
    await importRows(rows);
    setRecording(await recordsOnly());
    await writeStorage("mate.anniversaries", null);
    await writeStorage("flexable.lastBackup", null).catch(() => {});
    const value = await getProfile();
    userId.current = value.id;
    setUser(value);
    bump((x) => x + 1);
  }, []);
  return (
    <Ctx.Provider
      value={{
        user,
        ready,
        recording,
        startRecording: async () => {
          await beginRecords();
          await forgetLegacyToken();
          setRecording(true);
        },
        error,
        legacy,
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
