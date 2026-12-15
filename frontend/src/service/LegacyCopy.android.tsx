import { useEffect, useRef, useState } from "react";
import { Directory } from "expo-file-system";
import { getRandomBytesAsync } from "expo-crypto";
import { Button, Card, T } from "@/components/ui";
import { api, sessionGeneration } from "./api/client";
import { useSession } from "./Session";
import { Field, seoulDate } from "./ui";
import { seoulDateOf, validDate } from "./occurredAt";
import { readLegacy } from "./legacyTransferRange";
import { seal, unseal } from "./deviceBackup";

export default function LegacyCopy() {
  const { user } = useSession();
  const [from, setFrom] = useState(() => user ? seoulDateOf(user.createdAt) ?? "" : "");
  const [to, setTo] = useState(seoulDate);
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof readLegacy>>>();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const request = useRef<AbortController | null>(null);
  const generation = useRef(sessionGeneration());
  useEffect(() => () => { request.current?.abort(); request.current = null; }, []);
  function reset() {
    setPassword("");
    setConfirm("");
    setPreview(undefined);
  }
  async function run() {
    if (request.current) return;
    const control = new AbortController();
    request.current = control;
    const current = () => !control.signal.aborted && generation.current === sessionGeneration();
    setBusy(true);
    setMessage("");
    try {
      const data = await readLegacy(from, to, (a, b) =>
        api("/transactions?from=" + a + "&to=" + b, { signal: control.signal, timeoutMs: 45000 }), current);
      if (!current()) return;
      if (!data.rows.length) { reset(); setMessage("선택한 기간에 거래가 없어요."); return; }
      if (!preview || JSON.stringify(preview) !== JSON.stringify(data)) {
        if (preview) setMessage("조회 중 거래가 바뀌었어요. 새 합계를 확인해 주세요.");
        setPreview(data);
        return;
      }
      const bytes = await seal(data.rows, password, getRandomBytesAsync);
      if (!current()) return;
      const dir = await Directory.pickDirectoryAsync();
      if (!current()) return;
      const file = dir.createFile("member-ledger-" + Date.now() + ".tjl", "application/octet-stream");
      file.write(bytes);
      const saved = await file.bytes();
      if (saved.length !== bytes.length || !saved.every((v, i) => v === bytes[i])) throw Error("File mismatch");
      const verified = await unseal(saved, password);
      if (verified.length !== data.rows.length) throw Error("Count mismatch");
      if (current()) {
        reset();
        setMessage(verified.length + "건의 파일을 다시 열어 확인했어요. 로그아웃 후 기기 가계부에서 암호화 백업과 복원을 선택하세요. 복원하면 기기의 기존 거래가 교체돼요.");
      }
    } catch {
      if (current()) setMessage("거래 사본을 확인하지 못했어요. 연결과 저장 위치를 확인한 뒤 다시 시도해 주세요.");
    } finally {
      if (request.current === control) {
        request.current = null;
        setBusy(false);
        setPassword("");
        setConfirm("");
      }
    }
  }
  return <Card>
    <T weight="800">회원 거래를 기기로 옮기기</T>
    <T>선택한 기간의 수입·지출, 시각, 분류와 메모만 담아요. 예산·보상·예정 지출은 제외돼요. 조회할 때 납부일이 된 고정지출이 반영될 수 있어요.</T>
    {!preview ? <>
      <T>가입일보다 이전 거래가 있으면 시작일을 앞당겨 주세요.</T>
      <Field label="시작일 (YYYY-MM-DD)" maxLength={10} value={from} onChangeText={setFrom} editable={!busy} />
      <Field label="종료일 (YYYY-MM-DD)" maxLength={10} value={to} onChangeText={setTo} editable={!busy} />
    </> : <>
      <T weight="700">{from} ~ {to} · {preview.rows.length}건</T>
      <T>수입 {preview.totals.INCOME.toLocaleString("ko-KR")}원 · 지출 {preview.totals.EXPENSE.toLocaleString("ko-KR")}원</T>
      <T>회원 계정은 유지돼요. 파일 암호를 잊으면 복원할 수 없어요.</T>
      <Field label="새 파일 암호 (10자 이상)" secureTextEntry autoCorrect={false} autoCapitalize="none"
        maxLength={128} value={password} onChangeText={setPassword} editable={!busy} />
      <Field label="암호 확인" secureTextEntry autoCorrect={false} autoCapitalize="none"
        maxLength={128} value={confirm} onChangeText={setConfirm} editable={!busy} />
    </>}
    <Button label={busy ? "확인 중…" : preview ? "다시 확인하고 암호화 파일 저장" : "거래 내역 확인"}
      disabled={busy || !validDate(from) || !validDate(to) || from < "1900-01-01" || from > to || to > seoulDate() ||
        (!!preview && (password.trim().length < 10 || password !== confirm))}
      onPress={() => void run()} />
    {(preview || busy) && <Button label="취소" variant="ghost" onPress={() => {
      request.current?.abort(); reset(); setMessage("기존 거래는 그대로예요.");
    }} />}
    {!!message && <T accessibilityLiveRegion="polite">{message}</T>}
  </Card>;
}
