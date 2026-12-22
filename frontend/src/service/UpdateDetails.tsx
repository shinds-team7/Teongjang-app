import * as Updates from "expo-updates";
import { nativeBuildVersion } from "expo-application";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { Button, T } from "@/components/ui";
import { latestPreparation } from "./mate/preparation";

// On-device only. Never display raw log messages, URLs or stack traces.
export function UpdateDetails() {
  const info = Updates.useUpdates();
  const [events, setEvents] = useState<string[]>([]);
  const [result, setResult] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    void Updates.readLogEntriesAsync(86400000).then((logs) => {
      if (live) setEvents(logs.filter(e => ["warn", "error", "fatal"].includes(e.level))
        .sort((a, b) => b.timestamp - a.timestamp).slice(0, 4)
        .map(e => [new Date(e.timestamp).toLocaleTimeString("ko-KR"), e.code, e.updateId?.slice(0, 8)].filter(Boolean).join(" · ")));
    }).catch(() => { if (live) setEvents(["기록을 읽지 못했어요"]); });
    return () => { live = false; };
  }, [result]);
  const check = async () => {
    setBusy(true);
    try {
      const r = await Updates.checkForUpdateAsync();
      setResult(r.isAvailable ? "새 업데이트 있음" : r.isRollBackToEmbedded ? "내장본 복귀 요청" :
        r.reason === "updatePreviouslyFailed" ? "이 기기에서 실행 실패한 업데이트" :
        r.reason === "updateRejectedBySelectionPolicy" ? "적용 대상 아님" :
        r.reason === "noUpdateAvailableOnServer" ? "새 업데이트 없음" : r.reason);
    } catch {
      setResult("업데이트 서버 확인 실패");
    } finally { setBusy(false); }
  };
  const state = !Updates.isEnabled ? "비활성" : info.isUpdatePending ? "다음 실행에 적용" :
    info.isDownloading ? "다운로드 중" : info.isChecking ? "확인 중" :
    info.downloadError ? "다운로드 실패" : info.checkError ? "확인 실패" : "대기";
  return (
    <View style={{ gap: 6 }}>
      <T size={13} selectable>{[
        ["빌드 " + (nativeBuildVersion ?? "–"), Updates.channel, Updates.runtimeVersion].join(" · "),
        [Updates.isEmergencyLaunch ? "복구 실행" : Updates.isEmbeddedLaunch ? "내장본" : "OTA", Updates.updateId?.slice(0, 8), state].join(" · "),
        "AI 메이트 · " + latestPreparation(),
        busy ? "확인 중" : result,
        ...events,
      ].filter(Boolean).join("\n")}</T>
      <Button label="업데이트 상태 확인" variant="neutral" onPress={check} disabled={busy || info.isChecking || !Updates.isEnabled} />
    </View>
  );
}
