import Ionicons from "@expo/vector-icons/Ionicons";
import { useState } from "react";
import { router } from "expo-router";
import { Platform, Pressable, Share, View } from "react-native";
import { Button, Card, Screen, T } from "@/components/ui";
import { SubHeader } from "@/components/SubHeader";
import { colors } from "@/theme";
import { useSession } from "./Session";
import { ErrorNotice, Field } from "./ui";
import {
  mutatePaymentCollection,
  paymentNative,
} from "./paymentNotifications/native";
import { sessionGeneration } from "./api/client";
import { maskedNoticeJson } from "./paymentNotifications/mask";
import { WALLETS } from "./paymentNotifications/sources";
import {
  refreshPaymentImport,
  interruptPaymentImport,
  usePaymentImportState,
} from "./paymentNotifications/usePaymentImport";

export function PaymentNotificationsScreen() {
  const { user } = useSession();
  const owner = user ? String(user.id) : undefined;
  const data = usePaymentImportState();
  const [agreement, setAgreement] = useState<{
    owner?: string;
    accepted: boolean;
  }>({ accepted: false });
  const consent = agreement.owner === owner && agreement.accepted;
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const available = Platform.OS === "android" && !!paymentNative;
  const status = data.owner === owner ? data.status : undefined;
  const problems = data.owner === owner ? data.problems : [];
  const [selected, setSelected] = useState<string[]>([]);
  const [words, setWords] = useState<{ owner: string; include: string; exclude: string }>();
  const selectable = problems.filter(item => item.draft);
  const checked = selectable.filter(item => selected.includes(item.id));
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
      refreshPaymentImport();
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
                수집: {status?.enabled ? "켜짐" : "꺼짐"} · 알림 접근:{" "}
                {status?.allowed ? "허용" : "허용 필요"}
              </T>
              {status?.enabled && !status.connected && (
                <T>
                  알림 연결을 기다리고 있어요. 알림 접근 설정을 확인해 주세요.
                </T>
              )}
              <T>
                선택한 앱의 알림 제목·본문·시각만 기기에서 암호화해 최대 200개
                보관해요. 7일 지난 대기 알림은 다음 앱 실행이나 수집 처리에서
                지워요. 거래로 반영하면 원문을 지우고, 서버에는
                금액·가맹점·일시·카테고리만 기록해요. 저장된 거래는 직접
                삭제하거나 회원 탈퇴할 때까지 보관해요. 알림
                원문·카드번호·이름은 서버로 보내지 않아요.
              </T>
              <T>
                동의하지 않아도 나머지 기능은 사용할 수 있어요. 끄거나
                로그아웃하면 수집과 미반영 원문 보관을 중단해요.
              </T>
              {!status?.enabled && (
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityLabel="선택 카드 결제 알림 자동 기록 개인정보 수집·이용 동의"
                  accessibilityState={{ checked: consent }}
                  aria-checked={consent}
                  onPress={() => setAgreement({ owner, accepted: !consent })}
                  hitSlop={8}
                  style={{
                    minHeight: 56,
                    paddingVertical: 10,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 12,
                  }}
                >
                  <Ionicons
                    name={consent ? "checkbox" : "square-outline"}
                    size={30}
                    color={consent ? colors.brand : colors.textSub}
                  />
                  <T style={{ flex: 1 }}>
                    (선택) 위 내용을 확인하고 자동 기록에 동의해요
                  </T>
                </Pressable>
              )}
              <Button
                variant="soft"
                label="Android 알림 접근 설정 열기"
                disabled={busy || (!consent && !status?.enabled)}
                onPress={() => act(() => paymentNative!.openSettings())}
              />
              {status?.enabled && paymentNative?.setReview && (
                <Button variant="soft" disabled={busy || (status.review && status.pending > 0)}
                  label={status.review ? (status.pending ? "대기 알림 처리 후 자동 저장으로 변경" : "자동 저장으로 변경") : "확인 후 저장으로 변경"}
                  onPress={() => act(() => paymentNative!.setReview!(owner!, !status.review))} />
              )}
              {status?.enabled && paymentNative?.setSms && <>
                <T>삼성·Google 메시지의 새 알림 본문에서 카드 승인 문자를 찾아 앱을 열 때 기록해요. 본문이 숨겨져 있으면 직접 붙여넣어 주세요.</T>
                <T>결제 문자 본문과 수신 시각을 기기에 암호화해 최대 7일간 보관해요. 원문은 서버로 보내지 않으며 끄면 대기 중인 문자가 삭제돼요.</T>
                <Button variant="soft" disabled={busy}
                  label={status.sms ? "문자 자동 기록 끄고 대기 문자 삭제" : "선택 동의하고 문자 자동 기록 켜기"}
                  onPress={() => act(() => paymentNative!.setSms!(owner!, !status.sms))} />
              </>}
              {status?.enabled && paymentNative?.setWallet && <>
                <T weight="800">은행·간편결제 알림 (시험 기능)</T>
                <T>선택한 앱의 결제 알림 제목·본문·시각을 기기에 암호화해 최대 7일간 보관해요. 알림을 받은 시각 기준으로 확인함에 모으고 직접 확인한 건만 기록해요. 끄면 해당 앱의 대기 알림을 지워요.</T>
                {Object.entries(WALLETS).map(([pkg, name]) => {
                  const on = status.wallets?.includes(pkg);
                  return <Button key={pkg} variant="soft" disabled={busy}
                    label={on ? `${name} 끄고 대기 알림 삭제` : `${name} 선택 동의하고 켜기`}
                    onPress={() => act(() => paymentNative!.setWallet!(owner!, pkg, !on))} />;
                })}
              </>}
              {status?.enabled && owner && paymentNative?.setKeywords && <>
                <Button variant="soft" label={words?.owner === owner ? "필터 편집 닫기" : "결제 알림 키워드 필터"}
                  onPress={() => setWords(words?.owner === owner ? undefined : {
                    owner, include: status.include ?? "", exclude: status.exclude ?? "",
                  })} />
                {words?.owner === owner && <>
                  <T>새 알림에만 적용해요. 쉼표로 나누고, 모두 받으려면 비워 두세요. 제외 단어가 우선해요.</T>
                  <Field label="하나라도 포함할 단어" value={words.include} maxLength={120}
                    onChangeText={include => setWords({ ...words, include })} />
                  <Field label="제외할 단어" value={words.exclude} maxLength={120}
                    onChangeText={exclude => setWords({ ...words, exclude })} />
                  <Button label="필터 저장" disabled={busy} onPress={() => act(async () => {
                    await paymentNative!.setKeywords!(owner, words.include, words.exclude);
                    setWords(undefined);
                  })} />
                </>}
              </>}
              {status?.enabled ? (
                <Button
                  variant="soft"
                  label="자동 기록 끄고 대기 알림 지우기"
                  disabled={busy}
                  onPress={() =>
                    act(async () => {
                      await paymentNative!.configure(owner!, false);
                      setWords(undefined);
                      setAgreement({ owner, accepted: false });
                    })
                  }
                />
              ) : (
                <Button
                  label="동의하고 자동 기록 켜기"
                  disabled={busy || !owner || !consent || !status?.allowed}
                  onPress={() =>
                    act(() => paymentNative!.configure(owner!, true))
                  }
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
        {selectable.length > 1 && (
          <Card style={{ gap: 10 }}>
            <T weight="800">결제 확인함 · {selectable.length}건</T>
            <Button variant="soft" disabled={busy || data.busy}
              label={checked.length === selectable.length ? "전체 선택 해제" : "전체 선택"}
              onPress={() => setSelected(checked.length === selectable.length ? [] : selectable.map(i => i.id))} />
            <Button disabled={busy || data.busy || !checked.length}
              label={`선택한 ${checked.length}건 기록하기`}
              onPress={() => act(async () => {
                const generation = sessionGeneration();
                for (const item of checked) {
                  if (generation !== sessionGeneration()) return;
                  await paymentNative!.prepare(owner!, item.id, JSON.stringify(item.draft));
                }
                setSelected([]);
              })} />
          </Card>
        )}
        {problems.map((item) => (
          <Card key={item.id} style={{ gap: 10 }}>
            {item.draft && selectable.length > 1 && (
              <Pressable accessibilityRole="checkbox" disabled={busy || data.busy}
                accessibilityState={{ checked: selected.includes(item.id) }}
                onPress={() => setSelected(ids => ids.includes(item.id)
                  ? ids.filter(id => id !== item.id) : [...ids, item.id])}>
                <T>{selected.includes(item.id) ? "☑ 선택됨" : "☐ 선택하기"}</T>
              </Pressable>
            )}
            <T>{item.reason}</T>
            {item.refund && <>
              <T>취소 금액 {item.refund.amount.toLocaleString("ko-KR")}원 · 내역에는 반영되지 않았어요.</T>
              {!item.refund.matches.length && <T>최근 30일 내역에서 원래 결제를 찾지 못했어요.</T>}
              {item.refund.matches.map((tx) => (
                <Button key={tx.id} variant="soft" disabled={!tx.id}
                  label={`${tx.occurredAt.slice(5, 10)} ${tx.title} · 취소 후 ${(tx.amount - item.refund!.amount).toLocaleString("ko-KR")}원 예상`}
                  onPress={() => router.push({ pathname: "/transactions/[id]", params: { id: String(tx.id) } })} />
              ))}
            </>}
            {item.duplicate && (
              <>
                <T>비교 대상 · {item.duplicate.original.title} · {item.duplicate.original.amount.toLocaleString("ko-KR")}원</T>
                <T>새 알림 · {item.duplicate.draft.title} · {item.duplicate.draft.amount.toLocaleString("ko-KR")}원</T>
                <T>같은 결제라면 아래에서 알림을 제외해 주세요.</T>
                <Button variant="soft" label="다른 결제로 확인하고 추가" disabled={busy || data.busy}
                  onPress={() => act(async () => {
                    await paymentNative!.prepare(owner!, item.id, JSON.stringify(item.duplicate!.draft));
                  })} />
              </>
            )}
            {item.draft && (
              <Button label="확인하고 기록하기" disabled={busy || data.busy}
                onPress={() => act(async () => {
                  await paymentNative!.prepare(owner!, item.id, JSON.stringify(item.draft));
                })} />
            )}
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
    </View>
  );
}
