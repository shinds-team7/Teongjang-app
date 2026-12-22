import { router, useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { Linking, Platform, Pressable, StyleSheet, View } from "react-native";
import {
  Button,
  Card,
  Row,
  Screen,
  SwitchMark,
  T,
} from "@/components/ui";
import { colors } from "@/theme";
import { requestBudgetNotificationPermission, useBudgetNotificationStatus } from "./budgetNotification";
import { APP_VERSION, SUPPORT_EMAIL } from "./config";
import {
  useBudgetNotificationSetting,
  useEntryReminderSetting,
  useEntryReminderTime,
  useSeedReminderSetting,
} from "./reminderSetting";
import {
  EntryReminderTimeSheet,
  reminderTimeText,
} from "./EntryReminderTimeSheet";
import { devToolsAvailable } from "./DevNotificationsScreen";
import { markHomeGuidePending } from "./HomeGuide";
import { useSession } from "./Session";
import { backupStatus } from "./backupSchedule";
import { readStorage } from "./storage";
import { usePaymentImportState } from "./paymentNotifications/usePaymentImport";
import { addSampleLedger } from "./mate/sampleLedger";
import { seoulDate } from "./ui";
import { UpdateDetails } from "./UpdateDetails";
import { AI_PREVIEW, AI_TEST_VERSION } from "./variant";
/**
 * 앱 버전. 개발자 빌드(preview·development 채널)에서만 3초 안에 7번 누르면 숨은 개발자용 알림 원문 확인으로 간다.
 * Android 운영 앱에서 버전을 길게 누르면 원문 없는 업데이트·AI 준비 진단만 펼친다.
 */
function VersionText() {
  const taps = useRef<number[]>([]);
  const [details, setDetails] = useState(false);
  const label = (
    <T size={13} color={colors.textMuted}>
      앱 버전 {APP_VERSION}{AI_TEST_VERSION ? "\n" + AI_TEST_VERSION : ""}
    </T>
  );
  if (!devToolsAvailable()) return Platform.OS !== "android" ? label : (
    <>
      <Pressable accessibilityRole="button" accessibilityLabel="앱 버전 정보" accessibilityState={{ expanded: details }}
        onLongPress={() => setDetails(value => !value)} delayLongPress={1200}>
        {label}
      </Pressable>
      {details ? <UpdateDetails /> : null}
    </>
  );
  return (
    <Pressable
      accessibilityLabel={`앱 버전 ${APP_VERSION}`}
      onPress={() => {
        const now = Date.now();
        taps.current = [...taps.current.filter((t) => now - t < 3000), now];
        if (taps.current.length >= 7) {
          taps.current = [];
          router.push("/dev-notifications");
        }
      }}
    >
      {label}
    </Pressable>
  );
}
/** AI 메이트 테스트 앱 전용: 지난 9주 예시 지출 기록 넣기 */
function SampleLedgerButton() {
  const session = useSession();
  const [state, setState] = useState<"idle" | "busy" | string>("idle");
  return (
    <Card style={{ gap: 8 }}>
      <T weight="800">AI 메이트 테스트</T>
      <Button
        label={state === "busy" ? "넣는 중" : "예시 기록 넣기(지난 9주)"}
        variant="soft"
        disabled={state === "busy"}
        onPress={async () => {
          setState("busy");
          try {
            const n = await addSampleLedger(seoulDate());
            session.invalidate();
            setState(`${n}건을 넣었어요`);
          } catch {
            setState("넣지 못했어요");
          }
        }}
      />
      {state !== "idle" && state !== "busy" ? <T color={colors.textMuted}>{state}</T> : null}
    </Card>
  );
}

export function MyScreen() {
  const session = useSession();
  // Turning it off cancels the scheduled reminder; the home screen reschedules when it is back on.
  const [remind, setRemind] = useSeedReminderSetting();
  // Same for the reminder to record; the service layout reschedules it.
  const [remindEntry, setRemindEntry] = useEntryReminderSetting();
  // 알림창 상시 알림. 끄면 지우고, 켜면 서비스 레이아웃이 다시 띄운다.
  const [showBudget, setShowBudget] = useBudgetNotificationSetting();
  const budgetStatus = useBudgetNotificationStatus();
  const [entryTime, setEntryTime] = useEntryReminderTime();
  const [timeSheet, setTimeSheet] = useState(false);
  // 시트를 열 때마다 새로 만들어 저장하지 않은 선택이 남지 않게 한다
  const [timeSheetKey, setTimeSheetKey] = useState(0);
  // 예산 없이 기록만 하는 동안에는 예산에 딸린 항목(알림창 예산·수입일 알림·홈 가이드)을 숨긴다
  const onboarded = !!session.user?.onboarded;
  const budgetRow = Platform.OS === "android" && onboarded;
  const seedRow = Platform.OS !== "web" && onboarded;
  // 자동 백업이 실패 중이면 백업 메뉴 설명에 바로 보이게 한다(마이에 올 때마다 다시 읽는다)
  const [backupFailed, setBackupFailed] = useState(false);
  // 마지막 백업 날짜(한국 시간 YYYY-MM-DD). 백업한 적 없으면 비운다
  const [lastBackup, setLastBackup] = useState<string | null>(null);
  useFocusEffect(
    useCallback(() => {
      let active = true;
      void readStorage("flexable.lastBackup").then(v => {
        const t = v ? Date.parse(v) : NaN;
        if (active) setLastBackup(Number.isFinite(t) ? new Date(t + 9 * 3600000).toISOString().slice(0, 10) : null);
      }).catch(() => {});
      if (Platform.OS === "android")
        void backupStatus().then(v => { if (active) setBackupFailed(v === "failed"); }).catch(() => {});
      return () => { active = false; };
    }, []),
  );
  // 카드 자동 기록은 설명 대신 지금 상태만 보인다
  const payment = usePaymentImportState();
  const pay = payment.owner === String(session.user?.id) ? payment.status : undefined;
  const paymentValue = !pay ? undefined : !pay.enabled ? "꺼짐" : !pay.allowed ? "권한 필요" : !pay.connected ? "연결 확인 필요" : "사용 중";
  return (
    <Screen>
      <Card style={styles.group}>
        {onboarded ? (
          <Row first label="예산 설정" onPress={() => router.push("/budget/settings")} />
        ) : (
          <Row
            key="budget-start"
            first
            label="예산 설정하기"
            onPress={() => router.navigate("/home")}
          />
        )}
        <Row label="카테고리 관리" onPress={() => router.push("/categories")} />
        {/* 결제 알림 자동 기록과 지난 문자 가져오기는 같은 화면에 있다 */}
        {Platform.OS === "android" && (
          <Row
            label="카드 자동 기록"
            value={paymentValue}
            onPress={() => router.push("/payment-notifications")}
          />
        )}
      </Card>
      <Card style={styles.group}>
        <Row first label="백업·복원"
          caption={backupFailed ? "자동 백업을 저장하지 못했어요. 눌러서 확인해 주세요" : undefined}
          value={lastBackup ? `${Number(lastBackup.slice(5, 7))}월 ${Number(lastBackup.slice(8, 10))}일` : undefined}
          onPress={() => router.push("/backup")} />
      </Card>
      {Platform.OS !== "web" && (
        <Card style={styles.group}>
          {budgetRow && (
            <>
              <Row
                key="budget-notification"
                first
                label="알림창에 오늘 남은 예산"
                // 문제가 있을 때만 설명을 보인다
                caption={!showBudget ? undefined
                  : budgetStatus === "unavailable" ? "앱을 최신 버전으로 업데이트해 주세요"
                  : budgetStatus === "permission" ? "휴대폰에서 이 앱의 알림을 허용해 주세요"
                  : budgetStatus === "error" ? "알림을 표시하지 못했어요. 다시 켜 보세요"
                  : undefined}
                accessibilityRole="switch"
                accessibilityState={{ checked: showBudget }}
                aria-checked={showBudget}
                right={<SwitchMark on={showBudget} />}
                onPress={() => {
                  if (showBudget) setShowBudget(false);
                  else void requestBudgetNotificationPermission()
                    .catch(() => false)
                    .then(() => setShowBudget(true));
                }}
              />
              {showBudget && budgetStatus === "permission" && (
                <Row label="휴대폰 알림 설정 열기" onPress={() => void Linking.openSettings()} />
              )}
            </>
          )}
          {seedRow && (
            <Row
              first={!budgetRow}
              label="수입일 전날 알림"
              accessibilityRole="switch"
              accessibilityState={{ checked: remind }}
              aria-checked={remind}
              right={<SwitchMark on={remind} />}
              onPress={() => setRemind(!remind)}
            />
          )}
          <Row
            first={!budgetRow && !seedRow}
            label="기록 알림"
            accessibilityRole="switch"
            accessibilityState={{ checked: remindEntry }}
            aria-checked={remindEntry}
            right={<SwitchMark on={remindEntry} />}
            onPress={() => setRemindEntry(!remindEntry)}
          />
          {remindEntry && (
            <Row
              label="기록 알림 시간"
              value={entryTime ? reminderTimeText(entryTime) : "자동"}
              onPress={() => {
                setTimeSheetKey((k) => k + 1);
                setTimeSheet(true);
              }}
            />
          )}
        </Card>
      )}
      <Card style={styles.group}>
        {session.user && onboarded && (
          <Row first
            label="사용 가이드"
            onPress={() => {
              const id = session.user?.id;
              if (id === undefined) return;
              // 홈이 다시 보일 때 가이드를 연다(service/HomeGuide)
              void markHomeGuidePending(id).then(() => router.navigate("/home"));
            }}
          />
        )}
        {([ ["고객지원", "/support"], ["서비스 이용약관", "/terms"], ["개인정보처리방침", "/privacy"] ] as const).map(([label, href], i) => (
          <Row key={href} first={i === 0 && !onboarded} label={label} onPress={() => router.push(href)} />
        ))}
      </Card>
      {AI_PREVIEW && <SampleLedgerButton />}
      <View style={{ gap: 4, paddingHorizontal: 4 }}>
        <VersionText />
        <T size={13} color={colors.textMuted}>
          문의: {SUPPORT_EMAIL}
        </T>
      </View>
      <Button
        label="모든 기록 지우기"
        style={styles.deleteAccount}
        onPress={() => router.push("/account/delete")}
      />
      {Platform.OS !== "web" && (
        <EntryReminderTimeSheet
          key={timeSheetKey}
          visible={timeSheet}
          time={entryTime}
          onClose={() => setTimeSheet(false)}
          onChange={setEntryTime}
        />
      )}
    </Screen>
  );
}
const styles = StyleSheet.create({
  group: { padding: 0, overflow: "hidden" },
  // 짙은 회색 박스(지우기는 되돌릴 수 없어서 눈에 띄지 않게)
  deleteAccount: { backgroundColor: "#4B5563" },
});
