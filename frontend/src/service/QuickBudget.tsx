import { useRef, useState } from "react";
import { router } from "expo-router";
import { Button, Card, Screen, T } from "@/components/ui";
import { api } from "./api/client";
import { useSession } from "./Session";
import { digits, ErrorNotice, Field, money } from "./ui";

export function QuickBudget() {
  const session = useSession();
  const [balance, setBalance] = useState("");
  const [payday, setPayday] = useState("");
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  async function save() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      await api("/budget/settings", { method: "PUT", body: {
        balance: Number(balance), payday: Number(payday), incomeAmount: 0, fixedExpenses: [], protectedItems: [],
      } });
      await session.refreshUser();
      session.invalidate();
    } catch (e) {
      lock.current = false;
      setBusy(false);
      setError(e);
    }
  }
  return <Screen>
    <Card style={{ gap: 16 }}>
      <T size={22} weight="800">오늘 쓸 수 있는 돈 알아보기</T>
      <T>이미 쓴 돈을 뺀 지금 잔액을 입력해 주세요. 입력한 잔액과 기록 기준으로 추정해요.</T>
      <Field label="지금 쓸 수 있는 생활비" keyboardType="number-pad" value={balance}
        placeholder="예) 850000" onChangeText={v => setBalance(digits(v).slice(0, 12))}
        help={balance ? money(Number(balance)) + "원" : undefined} />
      <Field label="매월 수입일" keyboardType="number-pad" value={payday}
        placeholder="예) 25" onChangeText={v => setPayday(digits(v).slice(0, 2))} help="1~31일 중 입력하세요. 31은 말일이에요." />
      <T size={14}>고정지출·저축·카드 미결제액은 아직 반영되지 않아요. 수입 자동 기록도 마이에서 수입액을 입력하면 시작돼요.</T>
      <ErrorNotice error={error} />
      <Button label="하루 예산 확인하기" disabled={busy || !balance || Number(payday) < 1 || Number(payday) > 31} onPress={save} />
      <Button label="고정지출·저축까지 설정하기" variant="neutral" disabled={busy} onPress={() => router.push("/onboarding")} />
      <Button label="예산 없이 내역 보기" variant="ghost" disabled={busy}
        onPress={async () => {
          try { await session.startRecording(); router.replace("/transactions"); } catch (e) { setError(e); }
        }} />
    </Card>
  </Screen>;
}
