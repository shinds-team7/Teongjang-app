import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { AppState, Modal, Platform, View } from "react-native";
import { authenticateAsync } from "expo-local-authentication";
import { preventScreenCaptureAsync, allowScreenCaptureAsync } from "expo-screen-capture";
import { Button, T } from "@/components/ui";
import { readStorage, writeStorage } from "./storage";
import { useBudgetNotificationSetting, useWidgetSetting } from "./reminderSetting";

const key = "flexable.service.deviceLock";
const supported = Platform.OS === "android";
const Context = createContext({ enabled: false, busy: false, locked: false, toggle: async () => false });
export const useDeviceLock = () => useContext(Context);
/**
 * 잠금 화면이 떠 있는지. Android에서는 나중에 연 Modal이 잠금 화면 위에 올라오므로,
 * 앱을 열 때 저절로 뜨는 창(출석·보상·가이드·수입일 반영)은 잠겨 있는 동안 열지 않는다.
 */
export const useAppLocked = () => useContext(Context).locked;

export function DeviceLock({ children }: { children: ReactNode }) {
  const [enabled, setEnabled] = useState(!supported ? false : undefined);
  const [locked, setLocked] = useState(supported);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [budget, setBudget] = useBudgetNotificationSetting();
  const [widget, setWidget] = useWidgetSetting();
  const pending = useRef(false);
  const load = async () => {
    try {
      const on = (await readStorage(key)) === "on";
      if (on) await preventScreenCaptureAsync(key);
      setEnabled(on);
      setLocked(on);
      setError("");
    } catch {
      setError("잠금 설정을 확인하지 못했어요. 다시 시도해 주세요.");
    }
  };
  useEffect(() => {
    if (supported) void Promise.resolve().then(load);
    return () => { if (supported) void allowScreenCaptureAsync(key).catch(() => {}); };
  }, []);
  useEffect(() => {
    if (!enabled) return;
    const sub = AppState.addEventListener("change", state => {
      if (state === "background") setLocked(true);
    });
    return () => sub.remove();
  }, [enabled]);
  useEffect(() => {
    if (enabled && budget) setBudget(false);
    if (enabled && widget) setWidget(false);
  }, [budget, enabled, setBudget, widget, setWidget]);

  async function verify(change: boolean) {
    if (!supported || pending.current || enabled === undefined) return false;
    pending.current = true;
    setBusy(true);
    try {
      const result = await authenticateAsync({
        promptMessage: change ? "텅장관리 잠금 설정 변경" : "텅장관리 잠금 해제",
        cancelLabel: "취소", disableDeviceFallback: false,
      });
      if (!result.success || AppState.currentState === "background") {
        setError("기기 인증을 완료해 주세요.");
        return false;
      }
      if (change) {
        if (!enabled) {
          await preventScreenCaptureAsync(key);
          setBudget(false);
          setWidget(false);
        }
        await writeStorage(key, enabled ? null : "on");
        setEnabled(!enabled);
        if (enabled) await allowScreenCaptureAsync(key);
      }
      setLocked(false);
      setError("");
      return true;
    } catch {
      setError("기기 잠금 설정을 확인하고 다시 시도해 주세요.");
      return false;
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return (
    <Context.Provider value={{ enabled: enabled !== false, busy, locked: supported && locked, toggle: () => verify(true) }}>
      <View style={{ flex: 1 }} importantForAccessibility={locked ? "no-hide-descendants" : "auto"}>
        {children}
      </View>
      {supported && locked && (
        <Modal visible animationType="none" onRequestClose={() => {}}>
          <View style={{ flex: 1, justifyContent: "center", padding: 30, gap: 16, backgroundColor: "white" }}>
            <T size={22} weight="800">텅장관리</T>
            {!!error && <T>{error}</T>}
            {enabled === undefined ? (error ? <Button label="다시 시도" onPress={load} /> : null)
              : <Button label="기기 인증으로 열기" disabled={busy} onPress={() => void verify(false)} />}
          </View>
        </Modal>
      )}
    </Context.Provider>
  );
}
