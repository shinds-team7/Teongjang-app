import { useState } from "react";
import { Platform, View } from "react-native";
import { router } from "expo-router";
import * as DocumentPicker from "expo-document-picker";
import { Directory, File, Paths } from "expo-file-system";
import { Button, T } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { sessionGeneration } from "./api/client";
import { exportLedger, importLedger, inspectCsv, skippedLines, type Mapping } from "./ledgerCsv";
import { setPending } from "./receiptImport/store";
import type { Transaction } from "./types";
import { seoulDate } from "./ui";

export function CsvActions({ items, month }: { items: Transaction[]; month: string }) {
  const [file, setFile] = useState<{ text: string; header: string[]; mapping: Mapping }>();
  const [column, setColumn] = useState<keyof Mapping>();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const toast = useToast();
  if (Platform.OS === "ios") return null;
  const run = async (out: boolean) => {
    const generation = sessionGeneration();
    setBusy(true);
    setNote("");
    try {
      if (out) {
        const name = `ledger-${month}-${Date.now()}.csv`;
        const text = exportLedger(items);
        if (Platform.OS === "web") {
          const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
          const link = document.createElement("a");
          link.href = url;
          link.download = name;
          link.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        } else {
          const dir = await Directory.pickDirectoryAsync();
          if (sessionGeneration() !== generation) return;
          dir.createFile(name, "text/csv").write(text);
        }
        setNote(`${items.length}건을 내보냈어요`);
        return;
      }
      const picked = await DocumentPicker.getDocumentAsync({ type: "*/*", copyToCacheDirectory: true, base64: false });
      if (picked.canceled) return;
      const asset = picked.assets[0];
      const copy = Platform.OS === "android" ? new File(asset.uri) : null;
      try {
        if (!/\.csv$/i.test(asset.name) || (asset.size ?? copy?.size ?? 0) > 1000000) {
          setNote("1MB 이하의 CSV 파일을 선택해 주세요");
          return;
        }
        const text = await (copy ?? asset.file)?.text();
        if (!text || sessionGeneration() !== generation) return;
        try {
          const { header, mapping } = inspectCsv(text);
          setFile({ text, header, mapping });
          setColumn(undefined);
        } catch (e) {
          setNote(e instanceof Error ? e.message : "CSV 형식을 확인해 주세요");
          return;
        }

      } finally {
        if (copy?.uri.startsWith(Paths.cache.uri.replace(/\/$/, "") + "/")) {
          try { copy.delete(); } catch { /* OS cache cleanup */ }
        }
      }
    } catch {
      setNote("파일 작업이 완료되지 않았어요. 저장 위치와 권한을 확인해 주세요.");
    } finally {
      setBusy(false);
    }
  };
  return <View style={{ gap: 10 }}>
    <Button variant="soft" label={open ? "CSV 메뉴 닫기" : "CSV 가져오기·내보내기"} onPress={() => setOpen(!open)} />
    {open && <>
      <T>UTF-8 CSV에서 날짜·내용과 입금·출금 또는 구분·금액 열을 골라요. 은행마다 형식이 달라요. 최대 500건, 366일 범위까지 가능해요.</T>
      <Button label="가져와서 검토하기" disabled={busy} onPress={() => run(false)} />
      {file && <>
        <T weight="700">파일의 열을 확인해 주세요</T>
        <T>입금·출금 열을 고르면 구분·금액 대신 사용해요. 이체와 카드대금은 검토할 때 빼 주세요.</T>
        {([["date","날짜"],["title","내용"],["income","입금"],["expense","출금"],["kind","구분"],["amount","금액"],["category","분류"]] as const).map(([key,label]) =>
          <View key={key} style={{ gap: 5 }}>
            <Button variant="soft" label={label + " · " + (file.header[file.mapping[key]] || "선택 안 함")}
              onPress={() => setColumn(column === key ? undefined : key)} />
            {column === key && ["선택 안 함", ...file.header].map((name, i) =>
              <Button key={i} variant="ghost" label={i ? i + ". " + name : name}
                onPress={() => { setFile({ ...file, mapping: { ...file.mapping, [key]: i - 1 } }); setColumn(undefined); }} />)}
          </View>)}
        <Button label="거래 검토하기" onPress={() => {
          try {
            const { items, skipped } = importLedger(file.text, seoulDate(), file.mapping);
            setPending(items);
            setFile(undefined);
            setNote("");
            router.push("/transactions/import");
            if (skipped.length) toast(`형식이 맞지 않는 ${skippedLines(skipped)}을 빼고 ${items.length}건을 가져왔어요`);
          } catch (e) { setNote(e instanceof Error ? e.message : "열을 다시 확인해 주세요"); }
        }} />
        <Button variant="ghost" label="파일 닫기" onPress={() => setFile(undefined)} />
      </>}
      <T>선택한 달의 실제 거래 전체가 암호화되지 않은 파일로 저장돼요. 메모와 예정 지출은 제외해요.</T>
      <Button label={`${month} 전체 ${items.length}건 내보내기`} variant="soft"
        disabled={busy || !items.length} onPress={() => run(true)} />
      {!!note && <T>{note}</T>}
    </>}
  </View>;
}
