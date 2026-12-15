import { useMemo, useRef, useState } from "react";
import { Directory, File, Paths } from "expo-file-system";
import { getDocumentAsync } from "expo-document-picker";
import { Button, Screen, T } from "@/components/ui";
import { csvLabels, deviceCsvPreview, deviceCsvTable, exportDeviceCsv } from "./ledgerCsv";
import { allRecords, importCsvRows, type RecordRow } from "./deviceRecords.android";
import { mutatePaymentCollection } from "./paymentNotifications/native";
import { seoulDate } from "./ui";

export default function DeviceCsv({ rows, month, close }: { rows: RecordRow[]; month: string; close: () => void }) {
  const [table, setTable] = useState<ReturnType<typeof deviceCsvTable>>();
  const [existing, setExisting] = useState<RecordRow[]>([]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const preview = useMemo(() => table && deviceCsvPreview(table, existing, seoulDate()), [table, existing]);
  async function act(task: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setNote("");
    try { await task(); }
    catch { setNote("처리를 마치지 못했어요. UTF-8 CSV 파일과 저장 위치를 확인해 주세요."); }
    finally { lock.current = false; setBusy(false); }
  }
  async function pick() {
    const selected = await getDocumentAsync({ type: "*/*", copyToCacheDirectory: true });
    if (selected.canceled) return;
    const item = selected.assets[0];
    const copy = new File(item.uri);
    try {
      if (!/\.csv$/i.test(item.name) || !copy.size || copy.size > 1000000) throw Error("Size");
      const parsed = deviceCsvTable(await copy.text());
      setExisting(await mutatePaymentCollection(allRecords));
      setTable(parsed);
    } finally {
      if (copy.uri.startsWith(Paths.cache.uri.replace(/\/$/, "") + "/")) {
        try { copy.delete(); } catch { /* OS cache */ }
      }
    }
  }
  return <Screen>
    <T weight="800" size={24}>CSV 파일</T>
    {!table ? <>
      <T>한글 UTF-8, 1MB 이하, 최대 500건을 가져올 수 있어요. 내보낸 CSV는 암호화되지 않아요.</T>
      <Button label="가져올 파일 선택" disabled={busy} onPress={() => void act(pick)} />
      <Button label={month + " 거래 내보내기"} variant="neutral" disabled={busy || !rows.length} onPress={() => void act(async () => {
        const dir = await Directory.pickDirectoryAsync();
        dir.createFile("ledger-" + month + "-" + Date.now() + ".csv", "text/csv").write(exportDeviceCsv(rows));
        setNote(rows.length + "건을 내보냈어요.");
      })} />
    </> : <>
      <T>각 항목을 눌러 파일의 열을 바꿀 수 있어요. 날짜·구분·금액·내용은 필수예요.</T>
      {csvLabels.map((label, i) =>
        <Button key={label} label={label + " → " + (table.header[table.mapping[i]] ?? "선택 안 함")}
          variant="neutral" disabled={busy} onPress={() => {
            const mapping = [...table.mapping];
            mapping[i] = mapping[i] + 1 === table.header.length ? -1 : mapping[i] + 1;
            setTable({ ...table, mapping });
          }} />)}
      {preview ? <>
        <T>오류와 중복 후보는 제외해요. 날짜·구분·금액·내용이 같은 거래는 한 건만 등록해요.</T>
        <Button label={preview.fresh.length + "건 등록"} disabled={busy || !preview.fresh.length} onPress={() => void act(async () => {
          await mutatePaymentCollection(() => importCsvRows(preview.fresh));
          setNote(preview.fresh.length + "건을 등록했어요.");
          setTable(undefined);
          setExisting([]);
        })} />
      </> : <T>필수 항목과 중복 선택한 열을 확인해 주세요.</T>}
    </>}
    {!!note && <T accessibilityRole="alert">{note}</T>}
    <Button label={table ? "취소하고 돌아가기" : "가계부로 돌아가기"} variant="ghost" disabled={busy} onPress={close} />
    {preview?.lines.map(line => <T key={line}>{line}</T>)}
  </Screen>;
}
