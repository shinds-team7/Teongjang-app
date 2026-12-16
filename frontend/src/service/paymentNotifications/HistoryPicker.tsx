import { useRef, useState } from "react";
import { Linking, PermissionsAndroid } from "react-native";
import { router } from "expo-router";
import { Button, Card, Segment, T } from "@/components/ui";
import { sessionGeneration } from "../api/client";
import { setPending } from "../receiptImport/store";
import { paymentNative } from "./native";
import { approvalHistory } from "./history";

export function HistoryPicker() {
  const [days, setDays] = useState("30");
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [settings, setSettings] = useState(false);
  const running = useRef(false);
  const read = paymentNative?.readApprovalHistory;
  if (!read) return null;
  async function pick() {
    if (running.current || !read) return;
    running.current = true;
    const generation = sessionGeneration();
    setNote("");
    setBusy(true);
    setSettings(false);
    try {
      const status = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.READ_SMS);
      if (generation !== sessionGeneration()) return;
      if (status !== PermissionsAndroid.RESULTS.GRANTED) {
        setSettings(status === PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN);
        return setNote("문자 읽기를 허용하지 않았어요. 결제 문자를 직접 공유하거나 붙여넣어도 돼요.");
      }
      const messages = await paymentNative!.readApprovalHistory!(Number(days));
      if (generation !== sessionGeneration()) return;
      if (messages.length > 500) return setNote("후보가 500건을 넘어요. 더 짧은 기간을 골라 주세요.");
      const items = approvalHistory(messages);
      if (!items.length) return setNote("읽을 수 있는 승인 문자가 없어요. 카드사·금액·승인 시각이 있는 국내 결제만 가져와요.");
      setNote("검토할 거래 " + items.length + "건 · 형식을 확인할 수 없는 후보 " + (messages.length - items.length) + "건");
      setPending(items);
      router.push("/transactions/import");
    } catch {
      setNote("문자함을 읽지 못했어요. 문자 읽기 권한을 확인하거나 결제 문자를 공유해 주세요.");
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  return <Card style={{ gap: 12 }}>
    <Button variant="soft" label={expanded ? "문자 가져오기 닫기" : "과거 결제 문자 가져오기"}
      disabled={busy} onPress={() => setExpanded(!expanded)} />
    {expanded && <>
      <T>지난 카드 결제를 기록하기 위해 선택한 기간의 받은 문자(SMS)에서 승인 내역을 찾아요. 문자 읽기 권한은 문자함 전체에 접근할 수 있지만, 여기서 직접 요청할 때만 조회해요.</T>
      <T>문자 내용과 수신 시각은 기기에서만 처리해요. 원문은 저장하거나 전송하지 않고, 다음 화면에서 선택한 거래만 기록해요. 거절해도 다른 기능을 이용할 수 있어요.</T>
      <Segment value={days} items={["7","30","90"].map(key => ({ key, label: "최근 " + key + "일" }))} onChange={setDays} />
      <Button disabled={busy} label={busy ? "승인 문자 확인 중…" : "동의하고 문자함에서 찾기"} onPress={pick} />
      {!!note && <T accessibilityLiveRegion="polite">{note}</T>}
      {settings && <Button variant="soft" label="앱 권한 설정 열기" onPress={() => void Linking.openSettings()} />}
    </>}
  </Card>;
}
