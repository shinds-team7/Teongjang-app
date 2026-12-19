import { useCallback, useState } from "react";
import { router } from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import { Platform, Pressable, Share, View } from "react-native";
import { Button, Card, Row, Screen, SwitchMark, T } from "@/components/ui";
import { SubHeader } from "@/components/SubHeader";
import { colors } from "@/theme";
import { useSession } from "./Session";
import { ErrorNotice, Field } from "./ui";
import {
  mutatePaymentCollection,
  paymentNative,
} from "./paymentNotifications/native";
import { sessionGeneration } from "./api/client";
import { PaymentSetup } from "./paymentNotifications/PaymentSetup";
import { maskedNoticeJson } from "./paymentNotifications/mask";
import { HistoryPicker } from "./paymentNotifications/HistoryPicker";
import { WALLETS } from "./paymentNotifications/sources";
import { CARD_BRAND_NAMES } from "./paymentNotifications/cards";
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
  const [showSources, setShowSources] = useState(false);
  // 지원 목록·이용 안내는 눌러야 보인다. 끄기 확인, 문자 동의 안내도 필요할 때만 펼친다
  const [support, setSupport] = useState(false);
  const [guide, setGuide] = useState(false);
  const [confirmOff, setConfirmOff] = useState(false);
  const [smsConsent, setSmsConsent] = useState(false);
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
        <Card style={{ padding: 0, overflow: "hidden" }}>
          <Row
            first
            label="결제 알림 자동 기록"
            accessibilityRole="switch"
            accessibilityState={{ checked: !!status?.enabled, disabled: !available || !status || busy }}
            aria-checked={!!status?.enabled}
            disabled={!available || !status || busy || !owner}
            right={<SwitchMark on={!!status?.enabled} />}
            onPress={() => {
              if (!status) return;
              // 켤 때는 동의 시트(무엇을 읽고 얼마나 보관하는지)를 먼저 보인다
              if (!status.enabled) setSetupOwner(owner);
              // 대기 알림이 있으면 스위치는 확인만 연다. 지우기는 아래 [끄고 대기 알림 지우기]로만 한다
              else if (status.pending > 0) setConfirmOff(true);
              else act(async () => {
                await paymentNative!.configure(owner!, false);
                setConfirmOff(false);
                setWords(undefined);
                setSelected([]);
              });
            }}
          />
          <View style={{ paddingHorizontal: 16, paddingBottom: 14, gap: 10 }}>
            {!available ? (
              <T color={colors.textSub}>앱을 최신 버전으로 업데이트하면 쓸 수 있어요.</T>
            ) : !status ? (
              <T color={colors.textSub}>확인 중…</T>
            ) : !status.enabled ? null : !status.allowed ? (
              <>
                <T color={colors.warn} weight="700">알림 접근 권한이 필요해요</T>
                <Button variant="soft" label="권한 설정하기" disabled={busy}
                  onPress={() => act(() => paymentNative!.openSettings())} />
              </>
            ) : !status.connected ? (
              <>
                <T color={colors.warn} weight="700">결제 알림을 받지 못하고 있어요</T>
                {paymentNative?.reconnect && (
                  <Button variant="soft" label="다시 연결하기" disabled={busy}
                    onPress={() => act(() => paymentNative!.reconnect!(owner!))} />
                )}
              </>
            ) : (
              <T color={colors.positive} weight="700">● 정상 작동 중</T>
            )}
            {confirmOff && status?.enabled && (
              <>
                <T>끄면 아직 기록하지 않은 대기 알림 {status.pending}건도 지워져요.</T>
                <Button variant="soft" label="끄고 대기 알림 지우기" disabled={busy}
                  onPress={() => act(async () => {
                    await paymentNative!.configure(owner!, false);
                    setConfirmOff(false);
                    setWords(undefined);
                    setSelected([]);
                  })} />
                <Button variant="ghost" label="취소" disabled={busy} onPress={() => setConfirmOff(false)} />
              </>
            )}
          </View>
        </Card>
        {available && status?.enabled && (
          <Card style={{ padding: 0, overflow: "hidden" }}>
            {paymentNative?.setReview && (
              <Row
                first
                label="기록 방식"
                value={status.review ? "확인 후 저장" : "자동 저장"}
                caption={status.review && status.pending > 0 ? "대기 알림을 처리한 뒤 바꿀 수 있어요" : undefined}
                disabled={busy || (status.review && status.pending > 0)}
                onPress={() => act(() => paymentNative!.setReview!(owner!, !status.review))}
              />
            )}
            {paymentNative?.setSms && (
              <Row
                label="결제 문자도 기록"
                accessibilityRole="switch"
                accessibilityState={{ checked: !!status.sms }}
                aria-checked={!!status.sms}
                right={<SwitchMark on={!!status.sms} />}
                disabled={busy}
                onPress={() => status.sms
                  ? act(() => paymentNative!.setSms!(owner!, false))
                  : setSmsConsent(!smsConsent)}
              />
            )}
            {/* 문자 자동 기록 동의 전 안내: 켜기 전에 바로 보여야 한다 */}
            {paymentNative?.setSms && !status.sms && smsConsent && (
              <View style={{ paddingHorizontal: 16, paddingBottom: 14, gap: 10 }}>
                <T>삼성·Google 메시지의 새 알림 본문에서 카드 승인 문자를 찾아 앱을 열 때 기록해요. 본문이 숨겨져 있으면 문자 앱에서 결제 문자를 공유해 주세요.</T>
                <T>결제 문자 본문과 수신 시각을 기기에 암호화해 최대 7일간 보관해요. 원문은 서버로 보내지 않으며 끄면 대기 중인 문자가 삭제돼요.</T>
                <Button label="동의하고 켜기" disabled={busy}
                  onPress={() => act(async () => {
                    await paymentNative!.setSms!(owner!, true);
                    setSmsConsent(false);
                  })} />
              </View>
            )}
            {paymentNative?.setWallet && (
              <Row
                label="은행·간편결제 알림 (시험 기능)"
                accessibilityState={{ expanded: showSources }}
                right={<Ionicons name={showSources ? "chevron-up" : "chevron-down"} size={20} color={colors.textMuted} />}
                value={`${status.wallets?.length ?? 0}개 사용`}
                onPress={() => setShowSources(!showSources)}
              />
            )}
            {paymentNative?.setWallet && showSources && (
              <View style={{ paddingHorizontal: 16, paddingBottom: 14, gap: 10 }}>
                {/* 앱을 켜기 전에 보는 동의 안내 */}
                <T>선택한 앱의 결제 알림 제목·본문·시각을 기기에 암호화해 최대 7일간 보관해요. 알림을 받은 시각 기준으로 확인함에 모으고 직접 확인한 건만 기록해요. 끄면 해당 앱의 대기 알림을 지워요.</T>
                {Object.entries(WALLETS).map(([pkg, name]) => {
                  const on = status.wallets?.includes(pkg);
                  return <Button key={pkg} variant="soft" disabled={busy}
                    label={on ? `${name} 끄고 대기 알림 삭제` : `${name} 선택 동의하고 켜기`}
                    onPress={() => act(() => paymentNative!.setWallet!(owner!, pkg, !on))} />;
                })}
              </View>
            )}
            {owner && paymentNative?.setKeywords && (
              <Row
                label="키워드 필터"
                accessibilityState={{ expanded: words?.owner === owner }}
                right={<Ionicons name={words?.owner === owner ? "chevron-up" : "chevron-down"} size={20} color={colors.textMuted} />}
                value={status.include || status.exclude ? "사용 중" : undefined}
                onPress={() => setWords(words?.owner === owner ? undefined : {
                  owner, include: status.include ?? "", exclude: status.exclude ?? "",
                })}
              />
            )}
            {owner && words?.owner === owner && (
              <View style={{ paddingHorizontal: 16, paddingBottom: 14, gap: 10 }}>
                <T>새 알림에만 적용해요. 쉼표로 나누고, 모두 받으려면 비워 두세요. 제외 단어가 우선해요.</T>
                <Field label="하나라도 포함할 단어" value={words.include} maxLength={120}
                  onChangeText={include => setWords({ ...words, include })} />
                <Field label="제외할 단어" value={words.exclude} maxLength={120}
                  onChangeText={exclude => setWords({ ...words, exclude })} />
                <Button label="필터 저장" disabled={busy} onPress={() => act(async () => {
                  await paymentNative!.setKeywords!(owner, words.include, words.exclude);
                  setWords(undefined);
                })} />
              </View>
            )}
          </Card>
        )}
        <Card style={{ padding: 0, overflow: "hidden" }}>
          <Row first label="지원 카드·앱" onPress={() => setSupport(!support)}
            accessibilityState={{ expanded: support }}
            right={<Ionicons name={support ? "chevron-up" : "chevron-down"} size={20} color={colors.textMuted} />} />
          {support && (
            <View style={{ paddingHorizontal: 16, paddingBottom: 14, gap: 6 }}>
              <T weight="700">카드 앱 결제 알림</T>
              <T>신한 SOL페이 · 삼성카드 · 현대카드 · KB Pay · 롯데카드 · NH pay</T>
              <T color={colors.textSub} size={13}>국내 원화 승인만 기록해요.</T>
              {paymentNative?.setSms && <>
                <T weight="700" style={{ marginTop: 6 }}>결제 문자</T>
                <T>{Object.values(CARD_BRAND_NAMES).join(" · ")}</T>
                <T color={colors.textSub} size={13}>삼성 메시지·Google 메시지 앱으로 받은 국내 원화 승인 문자만 기록해요.</T>
              </>}
              {paymentNative?.setWallet && <>
                <T weight="700" style={{ marginTop: 6 }}>은행·간편결제 (시험 기능)</T>
                <T>{Object.values(WALLETS).join(" · ")}</T>
                <T color={colors.textSub} size={13}>직접 확인한 건만 기록해요.</T>
              </>}
            </View>
          )}
        </Card>
        {available && <HistoryPicker />}
        {available && status && (
          <Card style={{ gap: 8 }}>
            <T weight="700">
              {problems.length ? `확인이 필요한 거래 ${problems.length}건` : "확인이 필요한 거래가 없어요"}
            </T>
            {status.pending > 0 && <T size={13} color={colors.textSub}>처리 대기 {status.pending}건</T>}
            {status.lastCollectedAt != null && status.lastCollectedAt > 0 && (
              <T size={13} color={colors.textSub}>
                마지막 수집 {new Date(status.lastCollectedAt).toLocaleString("ko-KR")}
              </T>
            )}
            <Button variant="soft" label="새로고침" onPress={refreshPaymentImport} />
          </Card>
        )}
        {!!status?.dropped && (
          <T color={colors.warn}>
            보관 기간이나 개수 제한으로 처리하지 못한 알림 {status.dropped}개가 있어요. 거래내역을 확인해 주세요.
          </T>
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
            <T size={13}>{new Date(item.postedAt).toLocaleString("ko-KR")}</T>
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
        <Pressable accessibilityRole="button" onPress={() => setGuide(!guide)} style={{ alignSelf: "center", padding: 8 }}>
          <T size={14} color={colors.textSub} style={{ textDecorationLine: "underline" }}>
            {guide ? "이용 안내 닫기" : "ⓘ 자동 기록 이용 안내"}
          </T>
        </Pressable>
        {guide && (
          <Card style={{ gap: 10 }}>
            <T>앱을 열면 설정한 기록 방식에 따라 바로 기록하거나 확인 목록에 모아요.</T>
            <T>같은 가맹점에서 최근에 쓴 카테고리로 먼저 분류해요. 내역에서 고치거나 지울 수 있어요.</T>
            <T>취소·해외 이용·읽지 못한 알림과 중복이 의심되는 결제는 자동으로 기록하거나 지우지 않고 확인 목록에 보여 줘요.</T>
            <Button variant="soft" label="개인정보처리방침 보기" onPress={() => router.push("/privacy")} />
          </Card>
        )}
      </Screen>
      {owner && setupOwner === owner && (
        <PaymentSetup key={owner} owner={owner} onClose={closeSetup} />
      )}
    </View>
  );
}
