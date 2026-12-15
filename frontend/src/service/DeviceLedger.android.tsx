import { Routines } from "./Routines.android";
import DeviceCsv from "./DeviceCsv.android";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, View } from "react-native";
import { router } from "expo-router";
import { Button, Card, Screen, T } from "@/components/ui";
import { colors } from "@/theme";
import DevicePayments from "./DevicePayments.android";
import { mutatePaymentCollection, paymentNative } from "./paymentNotifications/native";
import BackupPanel from "./BackupPanel.android";
import { Field } from "./ui";
import { useDeviceLock } from "./DeviceLock";
import { quickEntry } from "./quickEntry";
import { listRoutines, createTemplate, methods, readMonth, removeRecord, saveRecord, type RecordRow } from "./deviceRecords.android";

const today = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
const money = (n: number) => n.toLocaleString("ko-KR") + "원";

export default function DeviceLedger({ onMember }: { onMember: () => void }) {
  const [month, setMonth] = useState(() => today().slice(0, 7));
  const [rows, setRows] = useState<RecordRow[]>();
  const [routines, setRoutines] = useState<Awaited<ReturnType<typeof listRoutines>>>();
  const [line, setLine] = useState("");
  const [kind, setKind] = useState<RecordRow["kind"]>("EXPENSE");
  const [method, setMethod] = useState("");
  const [category, setCategory] = useState<string>();
  const [details, setDetails] = useState(false);
  const [editing, setEditing] = useState<RecordRow>();
  const [error, setError] = useState("");
  const [revision, reload] = useState(0);
  const [busy, setBusy] = useState(false);
  const writing = useRef(false);
  const [csv, setCsv] = useState(false);
  const [backup, setBackup] = useState(false);
  const lock = useDeviceLock();
  const entry = quickEntry(line, today(), editing?.date);
  useEffect(() => {
    let live = true;
    Promise.all([readMonth(month), listRoutines()]).then(([data, rules]) => {
      if (live) { setRows(data); setRoutines(rules); }
    })
      .catch(() => { if (live) setError("기기 기록을 열 수 없어요. 앱을 삭제하지 말고 다시 시도해 주세요."); });
    return () => { live = false; };
  }, [month, revision]);

  const refresh = useCallback(() => {
    setRows(undefined);
    setError("");
    reload(n => n + 1);
  }, []);
  function reset() {
    setEditing(undefined);
    setLine("");
    setMethod("");
    setCategory(undefined);
    setDetails(false);
    setKind("EXPENSE");
  }
  async function write(action: () => Promise<void>, target = month) {
    if (writing.current) return;
    writing.current = true;
    setBusy(true);
    try {
      await mutatePaymentCollection(action);
      reset();
      setMonth(target);
      refresh();
    } catch {
      setError("저장하지 못했어요. 중복된 내역이나 저장 공간을 확인해 주세요.");
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }
  function move(delta: number) {
    const date = new Date(month + "-01T00:00:00Z");
    date.setUTCMonth(date.getUTCMonth() + delta);
    refresh();
    setMonth(date.toISOString().slice(0, 7));
  }
  const total = (type: RecordRow["kind"]) =>
    (rows ?? []).reduce((n, r) => n + (r.kind === type ? r.amount : 0), 0);
  if (csv) return <DeviceCsv rows={rows ?? []} month={month} close={() => { refresh(); setCsv(false); }} />;
  if (backup) return <BackupPanel close={() => { refresh(); setBackup(false); }} />;
  return (
    <Screen>
      <T weight="800" size={26}>내 기기 가계부</T>
      <T color={colors.textMuted}>이 기기에만 저장돼요. 앱을 삭제하기 전에 백업해 주세요. 기존 회원 기록과 합쳐지지 않아요.</T>
      <Card>
        <View style={{ gap: 12 }}>
          <View style={{ flexDirection: "row", gap: 8 }}>
            {(["EXPENSE", "INCOME"] as const).map(type =>
              <Button key={type} label={type === "EXPENSE" ? "지출" : "수입"}
                variant={kind === type ? "primary" : "neutral"} disabled={busy}
                onPress={() => setKind(type)} style={{ flex: 1 }} />)}
          </View>
          <Field label={editing ? "기록 수정" : "한 줄로 기록하기"} placeholder="어제 점심 8500"
            value={line} onChangeText={setLine} editable={!busy} maxLength={64} />
          <T>{entry && !entry.planned ? [entry.date, entry.title, money(entry.amount)].join(" · ")
            : entry?.planned ? "오늘까지의 거래를 적어 주세요." : "항목과 금액 사이에 한 칸을 띄워 주세요."}</T>
          <Button label={(category ?? (kind === "EXPENSE" ? entry?.category : "")) || "분류 선택"}
            variant="neutral" onPress={() => setDetails(!details)} disabled={busy} />
          {details && <Field label="분류" maxLength={40} value={category ?? (kind === "EXPENSE" ? entry?.category : "") ?? ""}
            onChangeText={setCategory} editable={!busy} />}
          {kind === "EXPENSE" && <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 5 }}>
            {methods.map(m => <Button key={m} label={m || "미지정"} variant={m === method ? "primary" : "neutral"}
              disabled={busy} onPress={() => setMethod(m)} />)}
          </View>}
          <Button label={editing ? "수정 완료" : "기기에 저장"} disabled={busy || !rows || !entry || entry.planned}
            onPress={() => {
              const parsed = quickEntry(line, today(), editing?.date);
              if (!parsed || parsed.planned) return;
              const { date, title, amount } = parsed;
              void write(() => saveRecord({ date, title, amount, kind, method: kind === "EXPENSE" ? method : "",
                category: (category ?? (kind === "EXPENSE" ? parsed.category : "") ?? "").trim() }, editing?.id), date.slice(0, 7));
            }} />
          {editing && <Button label="수정 취소" variant="ghost" onPress={reset} disabled={busy} />}
        </View>
      </Card>
      {!!error && <><T accessibilityRole="alert">{error}</T><Button label="다시 읽기" onPress={refresh} /></>}
      <DevicePayments refresh={refresh} paused={busy || !rows} />
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Button label="이전 달" variant="ghost" disabled={busy || !!editing} onPress={() => move(-1)} />
        <T weight="800">{month}</T>
        <Button label="다음 달" variant="ghost" disabled={busy || !!editing || month >= today().slice(0, 7)} onPress={() => move(1)} />
      </View>
      {rows && <T weight="700">수입 {money(total("INCOME"))} · 지출 {money(total("EXPENSE"))}</T>}
      {rows && methods.map(m => {
        const sum = rows.reduce((n,r) => n + (r.kind === "EXPENSE" && (r.method ?? "") === m ? r.amount : 0), 0);
        return sum ? <T key={m}>{m || "미지정"} · {money(sum)}</T> : null;
      })}
      {routines && <Routines data={routines} rows={rows ?? []} today={today()}
        disabled={busy || !rows || !!line} run={task => void write(task)}
        fill={t => { setLine(t.title + " " + t.amount); setMethod(t.method ?? ""); setCategory(t.category); setKind(t.kind); }} />}
      {rows?.length === 0 && <T>이 달에는 기록이 없어요.</T>}
      {rows?.map(row => <Card key={row.id}>
        <T color={colors.textMuted}>{row.date} · {row.kind === "INCOME" ? "수입" : "지출"}{row.category ? " · " + row.category : ""}{row.method ? " · " + row.method : ""}</T>
        {!!row.memo && <T>{row.memo}</T>}
        {!!row.occurredAt && <T>{new Date(Date.parse(row.occurredAt) + 32400000).toISOString().slice(11, 16)}</T>}
        <T weight="700" size={18}>{row.title}  {money(row.amount)}</T>
        <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
          <Button label="즐겨찾기" variant="ghost" disabled={busy || !!line}
            onPress={() => void write(() => createTemplate(row, false))} />
          <Button label="매월 반복" variant="ghost" disabled={busy || !!line}
            onPress={() => void write(() => createTemplate(row, true))} />
          <Button label="수정" variant="ghost" disabled={busy || !!line} onPress={() => {
            setEditing(row); setMethod(row.method ?? ""); setCategory(row.category ?? ""); setKind(row.kind); setLine(row.title + " " + row.amount);
          }} />
          <Button label="삭제" variant="ghost" disabled={busy || !!line} onPress={() =>
            Alert.alert("기록을 삭제할까요?", row.title + " " + money(row.amount), [
              { text: "취소", style: "cancel" },
              { text: "삭제", style: "destructive", onPress: () => void write(() => removeRecord(row.id)) },
            ])} />
        </View>
      </Card>)}
      <Button label="CSV 가져오기와 내보내기" variant="neutral" disabled={busy || !!line || !rows} onPress={() => setCsv(true)} />
      <Button label="암호화 백업과 복원" variant="neutral" disabled={busy || !!line || !rows} onPress={() => setBackup(true)} />
      <Button label={lock.enabled ? "앱 잠금 해제" : "앱 잠금 설정"} variant="neutral" disabled={lock.busy} onPress={() => void lock.toggle()} />
      <Button label="기존 회원 기록 열기" variant="neutral" onPress={() => {
        void mutatePaymentCollection(async () => {
          const status = await paymentNative?.status("device-v1");
          if (status?.enabled) {
            Alert.alert("기기 알림 수집이 켜져 있어요", "대기 중인 결제를 확인하고 수집을 중지한 다음 회원 기록을 열어 주세요.");
          } else onMember();
        }).catch(() => setError("알림 설정을 확인할 수 없어요. 다시 시도해 주세요."));
      }} disabled={busy} />
      <Button label="개인정보처리방침" variant="ghost" onPress={() => router.push("/privacy")} />
      <Button label="이용약관" variant="ghost" onPress={() => router.push("/terms")} />
    </Screen>
  );
}
