import { useDeviceLock } from "./DeviceLock";
import Ionicons from "@expo/vector-icons/Ionicons";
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
import { useToast } from "@/components/Toast";
import { colors } from "@/theme";
import { requestBudgetNotificationPermission, useBudgetNotificationStatus } from "./budgetNotification";
import { APP_VERSION, SUPPORT_EMAIL } from "./config";
import {
  useBudgetNotificationSetting,
  useWidgetSetting,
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
/**
 * 앱 버전. 개발자 빌드(preview·development 채널)에서만 3초 안에 7번 누르면 숨은 개발자용 알림 원문 확인으로 간다.
 * 운영 앱에서는 눌러도 아무 일도 없다.
 */
function VersionText() {
  const taps = useRef<number[]>([]);
  const label = (
    <T size={13} color={colors.textMuted}>
      앱 버전 {APP_VERSION}
    </T>
  );
  if (!devToolsAvailable()) return label;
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
export function MyScreen() {
  const deviceLock = useDeviceLock();
  const session = useSession();
  const toast = useToast();
  // Turning it off cancels the scheduled reminder; the home screen reschedules when it is back on.
  const [remind, setRemind] = useSeedReminderSetting();
  // Same for the reminder to record; the service layout reschedules it.
  const [remindEntry, setRemindEntry] = useEntryReminderSetting();
  // 알림창 상시 알림. 끄면 지우고, 켜면 서비스 레이아웃이 다시 띄운다.
  const [showBudget, setShowBudget] = useBudgetNotificationSetting();
  const [showWidget, setShowWidget] = useWidgetSetting();
  const budgetStatus = useBudgetNotificationStatus();
  const [entryTime, setEntryTime] = useEntryReminderTime();
  const [timeSheet, setTimeSheet] = useState(false);
  // 시트를 열 때마다 새로 만들어 저장하지 않은 선택이 남지 않게 한다
  const [timeSheetKey, setTimeSheetKey] = useState(0);
  // 예산 없이 기록만 하는 동안에는 예산에 딸린 항목(위젯·알림창 예산·수입일 알림·홈 가이드)을 숨긴다
  const onboarded = !!session.user?.onboarded;
  // 자동 백업이 실패 중이면 백업 메뉴 설명에 바로 보이게 한다(마이에 올 때마다 다시 읽는다)
  const [backupFailed, setBackupFailed] = useState(false);
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== "android") return;
      let active = true;
      void backupStatus().then(v => { if (active) setBackupFailed(v === "failed"); }).catch(() => {});
      return () => { active = false; };
    }, []),
  );
  return (
    <Screen>
      <Card style={styles.profile}>
        <View style={styles.avatar}>
          <Ionicons name="person" size={24} color={colors.brand} />
        </View>
        <View style={{ flex: 1 }}>
          <T size={17} weight="700">
            내 기기 가계부
          </T>
          <T size={13} color={colors.textMuted} style={{ marginTop: 4 }}>
            가입 없이 이 기기에만 저장돼요. 휴대폰을 바꾸거나 앱을 지우기 전에 백업해 주세요.
          </T>
        </View>
      </Card>
      <Card style={styles.group}>
        <Row first label="백업·복원"
          caption={backupFailed ? "자동 백업을 저장하지 못했어요. 눌러서 확인해 주세요" : "암호를 건 파일로 기록 전체를 저장하고 되살려요"}
          onPress={() => router.push("/backup")} />
        {/* 결제 알림 자동 기록과 지난 문자 가져오기는 같은 화면에 있다 */}
        {Platform.OS === "android" && (
          <Row
            label="카드 자동 기록"
            caption="결제 알림을 지출로 기록하고, 지난 결제 문자도 골라 가져와요"
            onPress={() => router.push("/payment-notifications")}
          />
        )}
      </Card>
      {Platform.OS === "android" && (
        <Card style={styles.group}>
          <Row first label="앱 잠금"
            caption="기기를 인증해 앱을 열어요. 다른 앱으로 이동하면 잠기고 화면 캡처와 예산 상시 알림은 꺼져요."
            accessibilityRole="switch" accessibilityState={{ checked: deviceLock.enabled }}
            right={<SwitchMark on={deviceLock.enabled} />}
            onPress={() => {
              if (!deviceLock.busy) void deviceLock.toggle().then(ok => {
                if (!ok) toast("기기 인증을 완료해야 잠금 설정을 바꿀 수 있어요");
              });
            }} />
          {onboarded && <Row label="위젯에 남은 예산 표시"
            caption="홈 화면에 텅장관리 위젯을 추가하면 마지막 확인 금액을 볼 수 있어요."
            accessibilityRole="switch" accessibilityState={{ checked: showWidget }}
            right={<SwitchMark on={showWidget} />}
            onPress={() => {
              if (deviceLock.enabled) toast("앱 잠금 중에는 위젯에 금액을 표시하지 않아요");
              else setShowWidget(!showWidget);
            }} />}
        </Card>
      )}
      {Platform.OS !== "web" && (
        <Card style={styles.group}>
          {onboarded && (
            <Row
              first
              label="수입일 전날 알림"
              caption="모은 돈을 반영할 때 알려 드려요"
              accessibilityRole="switch"
              accessibilityState={{ checked: remind }}
              aria-checked={remind}
              right={<SwitchMark on={remind} />}
              onPress={() => setRemind(!remind)}
            />
          )}
          <Row
            first={!onboarded}
            label="기록 알림"
            caption="24시간 동안 기록이 없으면 알려 드려요"
            accessibilityRole="switch"
            accessibilityState={{ checked: remindEntry }}
            aria-checked={remindEntry}
            right={<SwitchMark on={remindEntry} />}
            onPress={() => setRemindEntry(!remindEntry)}
          />
          {remindEntry && (
            <Row
              label="기록 알림 시간"
              caption={
                entryTime
                  ? `기록이 없는 날 ${reminderTimeText(entryTime)}에 알려 드려요`
                  : "자동: 마지막 기록 24시간 뒤"
              }
              onPress={() => {
                setTimeSheetKey((k) => k + 1);
                setTimeSheet(true);
              }}
            />
          )}
        </Card>
      )}
      <Card style={styles.group}>
        {(
          [
            ["예산 설정 바꾸기", "/budget/settings"],
            ["카테고리 관리", "/categories"],
            ["상시 알림", null],
          ] as const
        ).map(([label, href], i) =>
          i === 0 && !onboarded ? (
            // 기록만 하던 사용자는 홈의 간편 설정으로 예산을 시작한다(기존 기록은 그대로)
            <Row
              key="budget-start"
              first
              label="예산 설정하기"
              caption="잔액과 수입일을 넣으면 오늘 쓸 수 있는 돈을 계산해요"
              onPress={() => router.navigate("/home")}
            />
          ) : href ? (
            <Row
              key={href}
              first={i === 0}
              label={label}
              onPress={() => router.push(href)}
            />
          ) : (
            // 알림창 상시 알림은 기본 꺼짐. 직접 켤 때 권한을 요청한다.
            Platform.OS === "android" && onboarded && (
              <Row
                key="budget-notification"
                label="알림창에 오늘 남은 예산"
                caption={showBudget
                  ? budgetStatus === "unavailable" ? "설치된 앱에 알림 기능이 없어요. 새 앱 빌드가 필요해요"
                  : budgetStatus === "permission" ? "휴대폰에서 이 앱의 알림을 허용해 주세요"
                  : budgetStatus === "error" ? "알림을 표시하지 못했어요. 다시 켜 보세요"
                  : budgetStatus === "checking" ? "알림을 준비하고 있어요"
                  : "알림창을 내리면 남은 예산을 볼 수 있어요"
                  : "알림창에서 남은 예산을 표시하지 않아요"}
                accessibilityRole="switch"
                accessibilityState={{ checked: showBudget }}
                aria-checked={showBudget}
                right={<SwitchMark on={showBudget} />}
                onPress={() => {
                  if (deviceLock.enabled) toast("앱 잠금 중에는 예산 알림을 표시하지 않아요");
                  else if (showBudget) setShowBudget(false);
                  else void requestBudgetNotificationPermission()
                    .catch(() => false)
                    .then(() => setShowBudget(true));
                }}
              />
            )
          ),
        )}
        {Platform.OS === "android" && showBudget && budgetStatus === "permission" && (
          <Row label="휴대폰 알림 설정 열기" onPress={() => void Linking.openSettings()} />
        )}
        {session.user && onboarded && (
          <Row
            label="사용 가이드 다시 보기"
            onPress={() => {
              const id = session.user?.id;
              if (id === undefined) return;
              // 홈이 다시 보일 때 가이드를 연다(service/HomeGuide)
              void markHomeGuidePending(id).then(() => router.navigate("/home"));
            }}
          />
        )}
      </Card>
      <Card style={styles.group}>
        {([ ["고객지원", "/support"], ["서비스 이용약관", "/terms"], ["개인정보처리방침", "/privacy"] ] as const).map(([label, href], i) => (
          <Row key={href} first={i === 0} label={label} onPress={() => router.push(href)} />
        ))}
      </Card>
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
  profile: { flexDirection: "row", alignItems: "center", gap: 12 },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.brandSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  group: { padding: 0, overflow: "hidden" },
  // 짙은 회색 박스(지우기는 되돌릴 수 없어서 눈에 띄지 않게)
  deleteAccount: { backgroundColor: "#4B5563" },
  groupHead: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 52,
    paddingHorizontal: 20,
  },
});
