import { useCallback, useState } from "react";
import { router } from "expo-router";
import { Platform, Share, View } from "react-native";
import { Button, Card, Screen, T } from "@/components/ui";
import { SubHeader } from "@/components/SubHeader";
import { colors } from "@/theme";
import { useSession } from "./Session";
import { ErrorNotice } from "./ui";
import {
  mutatePaymentCollection,
  paymentNative,
} from "./paymentNotifications/native";
import { sessionGeneration } from "./api/client";
import { PaymentSetup } from "./paymentNotifications/PaymentSetup";
import { maskedNoticeJson } from "./paymentNotifications/mask";
import {
  refreshPaymentImport,
  interruptPaymentImport,
  usePaymentImportState,
} from "./paymentNotifications/usePaymentImport";

export function PaymentNotificationsScreen() {
  const { user } = useSession();
  const owner = user ? String(user.id) : undefined;
  const data = usePaymentImportState();
  const [setupOwner, setSetupOwner] = useState<string>();
  const closeSetup = useCallback(() => setSetupOwner(undefined), []);
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const available = Platform.OS === "android" && !!paymentNative;
  const status = data.owner === owner ? data.status : undefined;
  const problems = data.owner === owner ? data.problems : [];
  const act = async (fn: () => Promise<void>) => {
    if (busy) return;
    const generation = sessionGeneration();
    interruptPaymentImport();
    setBusy(true);
    setError(undefined);
    try {
      await mutatePaymentCollection(
        fn,
        () => generation === sessionGeneration(),
      );
      refreshPaymentImport();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={{ flex: 1 }}>
      <SubHeader title="카드 자동 기록" fallback="/my" />
      <Screen>
        <Card style={{ gap: 14 }}>
          <T weight="800" size={19}>
            결제 알림을 거래로 기록해요
          </T>
          <T>
            신한 SOL페이·삼성카드·현대카드·KB Pay·롯데카드·NH pay 앱의 국내 원화
            승인 알림을 읽어요. 앱을 열면 모인 알림을 가맹점 이름에 맞는 지출
            카테고리(못 고르면 기타)로 자동 기록하며, 내역에서 고치거나 지울 수
            있어요.
          </T>
          <T>
            취소·해외 이용·읽지 못한 알림과 중복이 의심되는 거래는 자동으로
            기록하거나 지우지 않아요. 아래 확인 목록을 보고 직접 기록을 수정해
            주세요.
          </T>
          {!available ? (
            <T>
              Android 새 버전에서 사용할 수 있어요. 이 앱에는 아직 알림 수집
              기능이 포함되지 않았어요.
            </T>
          ) : (
            <>
              <T>
                {status
                  ? `수집 ${status.enabled ? "켜짐" : "꺼짐"} · 알림 접근 ${status.allowed ? "허용" : "허용 필요"}`
                  : "수집 상태 확인 중…"}
              </T>
              {status?.enabled && (
                <>
                  <T>
                    {status.connected
                      ? "Android 알림 수집기 연결됨"
                      : "Android 알림 수집기 연결 대기 중"}
                  </T>
                  {!status.allowed || !status.connected ? (
                    <Button
                      variant="soft"
                      label={
                        status.allowed && paymentNative?.reconnect
                          ? "수집기 다시 연결"
                          : "Android 알림 접근 설정 열기"
                      }
                      disabled={busy}
                      onPress={() =>
                        act(() =>
                          status.allowed && paymentNative?.reconnect
                            ? paymentNative.reconnect(owner!)
                            : paymentNative!.openSettings(),
                        )
                      }
                    />
                  ) : null}
                </>
              )}
              {status?.enabled ? (
                <Button
                  variant="soft"
                  label="자동 기록 끄고 대기 알림 지우기"
                  disabled={busy}
                  onPress={() =>
                    act(() => paymentNative!.configure(owner!, false))
                  }
                />
              ) : (
                <Button
                  label="자동 기록 설정하기"
                  disabled={busy || !owner || !status}
                  onPress={() => setSetupOwner(owner)}
                />
              )}
              <Button
                variant="soft"
                label="개인정보처리방침 보기"
                onPress={() => router.push("/privacy")}
              />
              {!!status?.dropped && (
                <T>
                  보관 기간 또는 개수 제한으로 처리하지 못한 알림{" "}
                  {status.dropped}개가 있어요. 거래내역을 확인해 주세요.
                </T>
              )}
            </>
          )}
          <ErrorNotice
            error={error ?? (data.owner === owner ? data.error : undefined)}
            retry={refreshPaymentImport}
          />
          {available && !!(error ?? data.error) && (
            <Button
              variant="soft"
              label="수집 끄고 이 기기의 대기 알림 초기화"
              disabled={busy}
              onPress={() => act(() => paymentNative!.clear())}
            />
          )}
        </Card>
        {available && status && (
          <Card style={{ gap: 8 }}>
            <T weight="700">수집 현황</T>
            <T>
              처리 대기 {status.pending}건 · 이번 앱 실행 중 기록 {data.saved}건
            </T>
            {status.lastCollectedAt != null && status.lastCollectedAt > 0 && (
              <T>
                마지막 수집{" "}
                {new Date(status.lastCollectedAt).toLocaleString("ko-KR")}
              </T>
            )}
            {problems.length === 0 && <T>확인이 필요한 알림이 없어요.</T>}
            <Button
              variant="soft"
              label="수집 상태 새로고침"
              onPress={refreshPaymentImport}
            />
          </Card>
        )}
        {problems.map((item) => (
          <Card key={item.id} style={{ gap: 10 }}>
            <T>{item.reason}</T>
            <T>
              받은 시각:{" "}
              {new Date(item.postedAt + 9 * 3600000)
                .toISOString()
                .slice(5, 16)
                .replace("T", " ")}
            </T>
            {item.notice && (
              <>
                {/* 읽지 못한 알림: 이름·카드번호를 가린 원문을 보고 개발자에게 보내 파서를 고친다 */}
                <T size={13} color={colors.textSub} selectable>
                  {maskedNoticeJson(item.notice)}
                </T>
                <Button
                  variant="soft"
                  label="가려서 공유"
                  onPress={() =>
                    void Share.share({
                      message: maskedNoticeJson(item.notice!),
                    })
                  }
                />
                <T size={12} color={colors.textMuted}>
                  공유 전에 이름·카드번호가 가려졌는지 꼭 확인해 주세요
                </T>
              </>
            )}
            <Button
              variant="soft"
              label="거래내역 열기"
              onPress={() => router.push("/transactions")}
            />
            <T>
              카드 앱 이용내역과 텅장관리 거래내역을 대조한 뒤 직접 기록하거나
              수정해 주세요.
            </T>
            <Button
              variant="soft"
              label="확인했어요 · 이 알림 제외"
              disabled={busy}
              onPress={() =>
                act(() => paymentNative!.acknowledge(owner!, item.id))
              }
            />
          </Card>
        ))}
      </Screen>
      {owner && setupOwner === owner && (
        <PaymentSetup key={owner} owner={owner} onClose={closeSetup} />
      )}
    </View>
  );
}
