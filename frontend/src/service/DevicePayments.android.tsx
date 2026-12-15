import { useEffect, useRef, useState } from "react";
import { Alert, AppState, View } from "react-native";
import { Button, Card, T } from "@/components/ui";
import { CARD_BRAND_NAMES } from "./paymentNotifications/cards";
import { guessCategoryName } from "./receiptImport/guessCategory";
import { methods, sourceMethods, setSourceMethod, recordPayment, type RecordRow } from "./deviceRecords.android";
import { paymentNative as native, mutatePaymentCollection, type CollectionStatus } from "./paymentNotifications/native";
import { extraPaymentSources, parsePaymentNotice, paymentSourceName, isWallet, WALLETS } from "./paymentNotifications/sources";

const owner = "device-v1";
type Candidate = { id: string; source: string; reason: string; row?: Omit<RecordRow, "id"> };

export default function DevicePayments({ refresh, paused }: { refresh: () => void; paused: boolean }) {
  const [defaults, setDefaults] = useState<Record<string, string>>({});
  const [showDefaults, setShowDefaults] = useState(false);
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<CollectionStatus>();
  const [pending, setPending] = useState<Candidate[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [revision, bump] = useState(0);
  const saving = useRef(false);
  const reload = () => bump(n => n + 1);
  useEffect(() => {
    if (!native || paused) return;
    const module = native;
    let live = true;
    async function check() {
      if (!live || AppState.currentState !== "active") return;
      const state = await module.status(owner);
      if (!live) return;
      setStatus(state);
      if (!state.enabled) { setPending([]); return; }
      await module.setSources?.(extraPaymentSources());
      const savedMethods = await sourceMethods();
      if (!live) return;
      setDefaults(savedMethods);
      const candidates: Candidate[] = [];
      let saved = 0;
      for (const notice of await module.pending(owner)) {
        if (!live) return;
        const parsed = parsePaymentNotice(notice);
        const base = { id: notice.id, source: paymentSourceName(notice) };
        const approval = parsed.approval;
        if (!approval || approval.title.length > 40) {
          candidates.push({ ...base, reason: parsed.reason ?? "직접 확인이 필요해요" });
          continue;
        }
        const date = new Date(Date.parse(approval.occurredAt) + 32400000).toISOString().slice(0, 10);
        const row = { date, method: savedMethods[base.source] ?? "", category: guessCategoryName(approval.title, "EXPENSE") ?? "", title: approval.title, amount: approval.amount, kind: "EXPENSE" as const };
        if (state.review || isWallet(notice)) {
          candidates.push({ ...base, row, reason: "확인 후 저장" });
          continue;
        }
        const result = await recordPayment(notice.id, row);
        if (result === "duplicate") {
          candidates.push({ ...base, row, reason: "같은 날 같은 금액의 지출이 있어요" });
          continue;
        }
        if (result === "saved") saved++;
        await module.acknowledge(owner, notice.id);
      }
      if (!live) return;
      setPending(candidates);
      if (saved) {
        setMessage(saved + "건을 기기에 자동 저장했어요.");
        refresh();
      }
    }
    const run = () => void mutatePaymentCollection(check).catch(() => {
      if (live) setMessage("알림을 읽지 못했어요. 다시 확인해 주세요.");
    });
    run();
    const changes = module.addListener("onChange", run);
    const active = AppState.addEventListener("change", state => { if (state === "active") run(); });
    return () => { live = false; changes.remove(); active.remove(); };
  }, [paused, revision, refresh]);

  if (!native) return null;
  const mod = native;
  async function act(task: () => Promise<void>) {
    if (saving.current || paused) return;
    saving.current = true;
    setBusy(true);
    setMessage("");
    try { await mutatePaymentCollection(task); }
    catch { setMessage("처리하지 못했어요. 알림 접근과 기기 저장 공간을 확인해 주세요."); }
    finally { saving.current = false; setBusy(false); reload(); }
  }
  const blocked = busy || paused;
  return <Card>
    <Button label={"결제 알림·문자 " + (status?.enabled ? "켜짐" : "설정") + (pending.length ? " · 확인 " + pending.length + "건" : "")}
      variant="neutral" onPress={() => { setOpen(!open); reload(); }} />
    {!!message && <T accessibilityLiveRegion="polite">{message}</T>}
    {open && <View style={{ gap: 10 }}>
      <T>동의 후 지원 카드 앱의 새 결제 알림을 기기에 담고 앱을 열 때 지출로 저장해요. 알림 접근은 다른 앱 알림도 볼 수 있는 권한이에요. 문자함은 읽지 않아요.</T>
      {!status?.allowed && <Button label="Android 알림 접근 설정" onPress={() => void act(() => mod.openSettings())} />}
      {!status?.enabled ? <Button label="카드 알림 자동 저장에 동의하고 켜기" disabled={blocked || !status?.allowed}
        onPress={() => void act(async () => { await mod.setSources?.(extraPaymentSources()); await mod.configure(owner, true); })} /> :
        <>
          {!status.connected && <Button label="알림 연결 다시 시도" disabled={blocked}
            onPress={() => void act(async () => { await mod.reconnect?.(owner); })} />}
          <Button label={status.review ? "카드·문자 자동 저장으로 변경" : "매번 확인 후 저장으로 변경"} disabled={blocked}
            onPress={() => void act(() => mod.setReview!(owner, !status.review))} />
          <T>삼성·Google 메시지의 새 결제 문자 알림에 표시되는 본문만 읽어요.</T>
          <Button label={status.sms ? "결제 문자 알림 끄기" : "결제 문자 알림 수집에 동의하고 켜기"} variant="neutral" disabled={blocked}
            onPress={() => void act(() => mod.setSms!(owner, !status.sms))} />
          <T>간편결제와 은행 알림은 확인 후에만 저장해요.</T>
          {Object.entries(WALLETS).map(([pkg, name]) => {
            const on = !!status.wallets?.includes(pkg);
            return <Button key={pkg} label={name + (on ? " 끄기" : " 알림 수집 동의하고 켜기")} variant="neutral"
              disabled={blocked} onPress={() => void act(() => mod.setWallet!(owner, pkg, !on))} />;
          })}
          <Button label="알림 출처별 결제 수단" variant="neutral" onPress={() => setShowDefaults(!showDefaults)} />
          {showDefaults && <>
            <T>누르면 다음 수단으로 바뀌어요. 이미 저장된 거래는 바뀌지 않아요.</T>
            {[...new Set(["신한카드", ...Object.values(CARD_BRAND_NAMES), "문자", ...Object.values(WALLETS)])].map(name =>
              <Button key={name} label={name + " · " + (defaults[name] || "미지정")} variant="ghost" disabled={blocked}
                onPress={() => void act(() => setSourceMethod(name, methods[(methods.findIndex(m => m === (defaults[name] ?? "")) + 1) % methods.length]))} />)}
          </>}
          {pending.map(({ id, source, reason, row }) => <View key={id}>
            <T weight="700">{source} · {reason}</T>
            {row && <Button label={row.date + " " + row.title + " " + row.amount.toLocaleString("ko-KR") + "원 저장"}
              disabled={blocked} onPress={() => void act(async () => {
                await recordPayment(id, row, true);
                refresh();
                await mod.acknowledge(owner, id);
              })} />}
            <Button label="건너뛰기" variant="ghost" disabled={blocked} onPress={() => void act(() => mod.acknowledge(owner, id))} />
          </View>)}
          <Button label="수집 중지" variant="ghost" disabled={blocked} onPress={() =>
            Alert.alert("알림 수집을 중지할까요?", "대기 중인 알림은 삭제돼요. 저장한 거래는 그대로 남아요.", [
              { text: "취소", style: "cancel" },
              { text: "중지", onPress: () => void act(() => mod.configure(owner, false)) },
            ])} />
        </>}
    </View>}
  </Card>;
}
