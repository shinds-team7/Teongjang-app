import LegacyCopy from "./LegacyCopy.android";
import { useEffect, useRef, useState } from "react";
import { openDatabaseAsync } from "expo-sqlite";
import { Button, Card, T } from "@/components/ui";
import { api, sessionGeneration } from "./api/client";
import type { MemberSnapshot } from "./ledgerExport";
import { stageMember } from "./memberStaging";

export default function MemberCheck() {
  const active = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState("");
  useEffect(() => () => { active.current?.abort(); active.current = null; }, []);
  async function start() {
    if (active.current) return;
    const generation = sessionGeneration();
    const control = new AbortController();
    active.current = control;
    const current = () => !control.signal.aborted && generation === sessionGeneration();
    setBusy(true);
    setResult("");
    try {
      const snapshot = await api<MemberSnapshot>("/me/ledger-export", {
        method: "POST", timeoutMs: 60000, signal: control.signal,
      });
      if (!current()) return;
      const db = await openDatabaseAsync(":memory:", { useNewConnection: true });
      try {
        const totals = await stageMember(db, snapshot, current);
        if (current()) setResult("거래 " + totals.transactionCount + "건 · 예정 지출 " + totals.planCount +
          "건 · 모은 돈 " + totals.savingsTotal.toLocaleString("ko-KR") + "원 · 보유 의상 " + totals.ownedOutfitCount +
          "개를 확인했어요. 오늘 예산 비교와 기기 전환은 아직 진행하지 않았어요.");
      } finally { await db.closeAsync(); }
    } catch {
      if (current()) setResult("기록 확인을 마치지 못했어요. 회원 기록과 기기 가계부는 그대로예요.");
    } finally {
      if (active.current === control) { active.current = null; setBusy(false); }
    }
  }
  return <><LegacyCopy /><Card>
    <T weight="700">회원 기록 이전 준비</T>
    <T>회원 기록을 일시적으로 불러와 월별 수입과 지출, 설정, 보상을 확인해요. 확인 후 임시 기록은 지워져요.</T>
    <Button variant="neutral" label={busy ? "확인 취소" : "이전할 기록 확인"} onPress={() => {
      if (busy) { active.current?.abort(); setResult("확인을 취소했어요."); }
      else void start();
    }} />
    {!!result && <T accessibilityLiveRegion="polite">{result}</T>}
  </Card></>;
}
