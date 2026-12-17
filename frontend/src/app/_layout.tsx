import { Stack, usePathname } from "expo-router";
import { NavigationBar } from "expo-navigation-bar";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useState } from "react";
import { AppState, Platform, StyleSheet, View } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";

import { ToastProvider } from "@/components/Toast";
import { BudgetDraftProvider } from "@/service/BudgetDraft";
import { ForceUpdate } from "@/service/ForceUpdate";
import { useFetchUpdateOnResume } from "@/service/LaunchUpdate";
import { LaunchSplash } from "@/service/LaunchSplash";
import { SessionProvider, useSession } from "@/service/Session";
import { colors } from "@/theme";
import { useAppFonts } from "@/service/AppFonts";
import { installErrorReporting, setErrorScreen } from "@/service/errorReport";
import { markSplashHidden } from "@/service/splashVisibility";
import { writeStorage } from "@/service/storage";
import { isWebPublicPath, WEB_APP_ENABLED, WebAppOnly } from "@/service/WebPublicOnly";

export { CrashScreen as ErrorBoundary } from "@/service/CrashScreen";

// 자동 숨김 방지는 index.js에서 Router와 화면 모듈보다 먼저 등록한다.
installErrorReporting();

// 3.0.0(30)의 앱 잠금·홈 화면 위젯 설정값. 두 기능을 없앴으므로 남은 값을 지운다.
// 잠금을 켤 때 꺼 둔 알림창 예산 설정은 건드리지 않는다(다시 켜지지 않게).
for (const key of ["flexable.service.deviceLock", "flexable.service.widget"])
  void writeStorage(key, null).catch(() => {});

/** 오류 기록에 남길 지금 화면 경로를 알린다 */
function ErrorScreenTracker() {
  const pathname = usePathname();
  useEffect(() => {
    setErrorScreen(pathname);
  }, [pathname]);
  return null;
}

function SessionReady({ onReady }: { onReady: (ready: boolean) => void }) {
  const { ready } = useSession();
  useEffect(() => {
    onReady(ready);
  }, [ready, onReady]);
  return null;
}

/** 공통 틀(안전영역·폰 프레임·토스트)과 세션을 둔다. */
export default function RootLayout() {
  useFetchUpdateOnResume();
  const pathname = usePathname();
  // The public website shows only the store-linked pages; everything else points to the app.
  const webClosed = Platform.OS === "web" && !WEB_APP_ENABLED && !isWebPublicPath(pathname);
  const [fontsReady, fontError] = useAppFonts();
  const [minimumShown, setMinimumShown] = useState(Platform.OS === "web");
  const [sessionReady, setSessionReady] = useState(false);
  const finishMinimum = useCallback(() => setMinimumShown(true), []);
  useEffect(() => {
    if (Platform.OS === "web") markSplashHidden();
  }, []);
  useEffect(() => {
    if (Platform.OS !== "android") return;
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") NavigationBar.setHidden(true);
    });
    return () => sub.remove();
  }, []);
  if (fontError) throw fontError;
  // 시작 화면 아래에 네비게이터를 미리 마운트해 홈 데이터를 준비한다.
  return (
    <SafeAreaProvider>
      <View style={styles.outer}>
        <SafeAreaView style={styles.phone} edges={["top", "bottom"]}>
          <StatusBar style="dark" />
          {Platform.OS === "android" && <NavigationBar hidden />}
          {fontsReady && (
            <ToastProvider>
              <SessionProvider>
                <SessionReady onReady={setSessionReady} />
                <ErrorScreenTracker />
                <BudgetDraftProvider>
                  {Platform.OS === "android" && minimumShown && <ForceUpdate />}
                  <View style={{ flex: 1, display: webClosed ? "none" : "flex" }}>
                    <Stack
                      screenOptions={{
                        headerShown: false,
                        contentStyle: { backgroundColor: colors.bg },
                      }}
                    />
                  </View>
                  {webClosed && (
                    <View style={StyleSheet.absoluteFill}>
                      <WebAppOnly />
                    </View>
                  )}
                </BudgetDraftProvider>
              </SessionProvider>
            </ToastProvider>
          )}
        </SafeAreaView>
        {Platform.OS !== "web" && (
          <LaunchSplash
            appReady={!!fontsReady && sessionReady}
            onMinimumShown={finishMinimum}
          />
        )}
      </View>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  outer: {
    flex: 1,
    backgroundColor: Platform.OS === "web" ? "#DCE1EA" : "#fff",
    alignItems: "center",
  },
  phone: {
    flex: 1,
    width: "100%",
    maxWidth: 440,
    backgroundColor: "#fff",
    overflow: "hidden",
    ...(Platform.OS === "web"
      ? ({ boxShadow: "0 0 24px rgba(16,24,40,0.08)" } as object)
      : {}),
  },
});
