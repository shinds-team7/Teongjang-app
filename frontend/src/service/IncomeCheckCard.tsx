import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { Button, Card, T } from "@/components/ui";
import { colors } from "@/theme";
import { api, ApiError } from "./api/client";
import { ErrorNotice, MoneyField, money } from "./ui";
import type { Income } from "./types";

type Pending = NonNullable<Income["pending"]>;

/**
 * 수입일 확인(policies §11). 예정 수입액은 저절로 기록하지 않는다. 수입일이 지나면 홈 위쪽에서 들어왔는지 묻고,
 * [들어왔어요]·[이 금액으로 기록]을 누를 때만 그 수입일 날짜의 수입 거래로 저장한다. [기록 안 함]은 이번 수입일에 다시 묻지 않는다.
 * 같은 날 뜨는 시드머니 반영 창과 겹치지 않도록 모달이 아니라 홈 안의 카드로 둔다.
 */
export function IncomeCheckCard({
  pending,
  onDone,
}: {
  pending: Pending;
  onDone: () => void;
}) {
  const [edit, setEdit] = useState(false);
  const [amount, setAmount] = useState(pending.amount);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [, month, day] = pending.payday.split("-").map(Number);

  const answer = async (record: boolean, value?: number) => {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await api("/budget/income", {
        method: "POST",
        body: {
          payday: pending.payday,
          record,
          ...(value !== undefined ? { amount: value } : {}),
        },
      });
      onDone();
    } catch (e) {
      // 다른 기기에서 이미 답했으면 다시 읽어 카드를 내린다.
      if (e instanceof ApiError && e.code === "INCOME_NOT_PENDING") onDone();
      else setError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card style={styles.card}>
      <View style={{ gap: 4 }}>
        <T size={16} weight="700" accessibilityRole="header">
          {month}월 {day}일 수입이 들어왔나요?
        </T>
        <T size={14} color={colors.textSub} style={{ lineHeight: 20 }}>
          예정 수입 {money(pending.amount)}원을 수입으로 기록하면 오늘 쓸 수 있는
          돈에 바로 반영돼요
        </T>
      </View>
      {edit ? (
        <>
          <MoneyField
            label="실제로 받은 금액 (원)"
            value={amount}
            onChange={setAmount}
          />
          <ErrorNotice error={error} />
          <View style={styles.row}>
            <Button
              label="취소"
              variant="neutral"
              disabled={busy}
              style={{ flex: 1 }}
              onPress={() => setEdit(false)}
            />
            <Button
              label={busy ? "기록하는 중…" : "이 금액으로 기록"}
              disabled={busy || amount < 1}
              style={{ flex: 1 }}
              onPress={() => answer(true, amount)}
            />
          </View>
        </>
      ) : (
        <>
          <ErrorNotice error={error} />
          <View style={styles.row}>
            <Button
              label="기록 안 함"
              variant="neutral"
              disabled={busy}
              style={{ flex: 1 }}
              onPress={() => answer(false)}
            />
            <Button
              label={busy ? "기록하는 중…" : "들어왔어요"}
              disabled={busy}
              style={{ flex: 1 }}
              onPress={() => answer(true)}
            />
          </View>
          <Button
            label="금액이 달라요"
            variant="ghost"
            disabled={busy}
            onPress={() => setEdit(true)}
          />
        </>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: 12 },
  row: { flexDirection: "row", gap: 8 },
});
