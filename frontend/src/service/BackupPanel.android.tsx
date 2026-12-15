import { useRef, useState } from "react";
import { getRandomBytesAsync } from "expo-crypto";
import * as Picker from "expo-document-picker";
import { Directory, File } from "expo-file-system";
import { Button, Screen, T } from "@/components/ui";
import { mutatePaymentCollection } from "./paymentNotifications/native";
import { Field } from "./ui";
import { backupLimit, seal, unseal } from "./deviceBackup";
import { allRecords, restoreRecords, type RecordRow } from "./deviceRecords.android";

export default function BackupPanel({ close }: { close: () => void }) {
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState<RecordRow[]>();
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  async function run(action: () => Promise<void>, failure: string) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setMessage("");
    try { await action(); }
    catch { setMessage(failure); }
    finally {
      working.current = false;
      setBusy(false);
      setPassword("");
      setAgain("");
    }
  }
  async function save() {
    const rows = await mutatePaymentCollection(allRecords);
    if (!rows.length) { setMessage("백업할 기기 기록이 없어요."); return; }
    const bytes = await seal(rows, password, getRandomBytesAsync);
    const dir = await Directory.pickDirectoryAsync();
    const file = dir.createFile("ledger-" + Date.now() + ".tjl", "application/octet-stream");
    file.write(bytes);
    const saved = await file.bytes();
    if (saved.length !== bytes.length || !saved.every((v, i) => bytes[i] === v)) throw Error("Write failed");
    setMessage(rows.length + "건을 백업했어요. 새 기기에서 같은 암호로 복원할 수 있어요.");
  }
  async function pick() {
    const result = await Picker.getDocumentAsync({ type: "*/*", copyToCacheDirectory: true });
    if (result.canceled) return;
    const copy = new File(result.assets[0].uri);
    try {
      if (!copy.size || copy.size > backupLimit) throw Error("Size");
      const rows = await unseal(await copy.bytes(), password);
      if (!rows.length) throw Error("No records");
      setPending(rows);
    } finally {
      try { copy.delete(); } catch { /* Encrypted cache copy only. */ }
    }
  }
  const valid = password.trim().length >= 10;
  return <Screen>
    <T size={24} weight="800">암호화 백업과 복원</T>
    <T>이 기기의 수입·지출 기록만 담아요. 회원 계정, 알림 설정, 즐겨찾기, 반복 규칙과 분류 한도는 파일에 포함되지 않아요. 암호를 잊으면 복원할 수 없어요.</T>
    {pending ? <>
      <T weight="700">파일의 {pending.length}건으로 현재 기기 기록 전체를 교체할까요?</T>
      <T>기존 기록은 사라져요. 보관하려면 취소하고 먼저 백업해 주세요.</T>
      <Button label="전체 교체하고 복원" disabled={busy} onPress={() => void run(async () => {
        await mutatePaymentCollection(() => restoreRecords(pending));
        setPending(undefined);
        setMessage(pending.length + "건을 복원했어요.");
      }, "복원하지 못했어요. 저장 공간을 확인해 주세요.")} />
    </> : <>
      <Field label="백업 암호 (10자 이상)" secureTextEntry autoCapitalize="none" autoCorrect={false}
        maxLength={128} value={password} onChangeText={setPassword} editable={!busy} />
      <Field label="새 백업을 만들 때만 암호 확인" secureTextEntry autoCapitalize="none" autoCorrect={false}
        maxLength={128} value={again} onChangeText={setAgain} editable={!busy} />
      <Button label="백업 저장 폴더 선택" disabled={busy || !valid || password !== again}
        onPress={() => void run(save, "백업이 완료되지 않았어요. 저장 위치와 용량을 확인해 주세요.")} />
      <Button label="복원할 파일 선택" variant="neutral" disabled={busy || !valid}
        onPress={() => void run(pick, "파일을 열 수 없어요. 암호와 백업 파일을 확인해 주세요.")} />
    </>}
    <T accessibilityLiveRegion="polite">{busy ? "처리 중이에요…" : message}</T>
    <Button label={pending ? "복원 취소" : "가계부로 돌아가기"} disabled={busy} variant="ghost" onPress={close} />
  </Screen>;
}
