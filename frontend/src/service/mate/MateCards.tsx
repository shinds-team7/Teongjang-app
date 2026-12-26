// Result and proposal cards of the AI 메이트. Numbers come from the ledger (answer.ts), never from the model.
// Saving happens only here, after the user taps a button: one idempotency key per card, a lock against
// double taps, and a check for an existing record with the same date and amount (card/SMS auto records).
import { getTransaction, getTransactions } from "../recordQueries";
import { useCategories } from "../recordHooks";
import * as Crypto from "expo-crypto";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import { CalendarPicker } from "@/components/CalendarPicker";
import { Button, Card, T } from "@/components/ui";
import { colors, noOutline } from "@/theme";
import { won } from "@/utils/format";
import { api, sessionGeneration } from "../api/client";
import { CategoryPicker } from "../CategoryPicker";
import { errorText, whenText } from "../chatbot/model";
import { occurredAtFor } from "../occurredAt";
import { parseAmount } from "../scheduleDraft";
import { useSession } from "../Session";
import type { Transaction } from "../types";
import { seoulDate } from "../ui";
import type { Card as CardData, Row } from "./answer";
import type { EditChange, RecordDraft } from "./intent";
import type { TxRef } from "@/local/mate";

export function RowsCard({ title, rows, note }: { title: string; rows: Row[]; note?: string }) {
  return (
    <Card style={{ gap: 8 }}>
      <T weight="800">{title}</T>
      {rows.map((r) => (
        <View key={r.label} style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
          <T style={{ flex: 1 }} numberOfLines={1}>
            {r.label}
          </T>
          <T weight="700" num>
            {r.value}
          </T>
          {r.sub ? (
            <T size={13} color={colors.textMuted} num style={{ minWidth: 44, textAlign: "right" }}>
              {r.sub}
            </T>
          ) : null}
        </View>
      ))}
      {note ? (
        <T size={12} color={colors.textMuted}>
          {note}
        </T>
      ) : null}
    </Card>
  );
}

export function ChangeCard({ data }: { data: Extract<CardData, { kind: "change" }> }) {
  return (
    <Card style={{ gap: 10 }}>
      <T weight="800">{data.title}</T>
      {data.rows.map((r) => (
        <View key={r.label} style={{ gap: 2 }}>
          <T size={13} color={colors.textSub}>
            {r.label}
          </T>
          <T size={17} weight="800" num color={r.after < 0 ? colors.danger : colors.text}>
            {won(r.before)}원 → {won(r.after)}원
          </T>
        </View>
      ))}
      {data.note ? (
        <T size={12} color={colors.textMuted}>
          {data.note}
        </T>
      ) : null}
    </Card>
  );
}

export function SetupCard() {
  return (
    <Card style={{ gap: 10 }}>
      <T weight="800">예산 설정이 필요해요</T>
      <Button label="예산 설정하기" onPress={() => router.push("/onboarding")} />
    </Card>
  );
}

type Status = "ready" | "saving" | "done" | "cancelled";

/** One proposed record: [수정] [기록하기] [취소]. Editing changes amount, title, date and category. */
export function RecordCard({ draft, disabled }: { draft: RecordDraft; disabled?: boolean }) {
  const session = useSession();
  const [key] = useState(() => Crypto.randomUUID());
  const [value, setValue] = useState(draft);
  const [editing, setEditing] = useState(false);
  const [amountText, setAmountText] = useState(won(draft.amount));
  const [calendar, setCalendar] = useState(false);
  const [status, setStatus] = useState<Status>("ready");
  const [error, setError] = useState("");
  const [same, setSame] = useState<Transaction | null>(null);
  const [confirmSame, setConfirmSame] = useState(false);
  const lock = useRef(false);
  const categories = useCategories(editing ? value.type : null);
  const label = value.type === "EXPENSE" ? "지출" : "수입";

  // A card/SMS auto record or an earlier entry may already hold this payment.
  useEffect(() => {
    let alive = true;
    getTransactions({ from: value.date, to: value.date, type: value.type })
      .then((r) => alive && setSame(r.items.find((t) => t.amount === value.amount) ?? null))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [value.date, value.amount, value.type]);

  const save = async () => {
    if (lock.current || status !== "ready" || disabled) return;
    if (same && !confirmSame) {
      setConfirmSame(true);
      return;
    }
    lock.current = true;
    setStatus("saving");
    setError("");
    const generation = sessionGeneration();
    try {
      await api("/transactions", {
        method: "POST",
        key,
        body: {
          type: value.type,
          title: value.title.slice(0, 40),
          amount: value.amount,
          categoryId: value.categoryId,
          occurredAt: occurredAtFor(value.date, undefined, new Date()),
        },
      });
      if (generation !== sessionGeneration()) return;
      session.invalidate();
      setStatus("done");
    } catch (e) {
      if (generation !== sessionGeneration()) return;
      setError(errorText(e));
      setStatus("ready");
    } finally {
      lock.current = false;
    }
  };

  const locked = disabled || status !== "ready";
  return (
    <Card style={{ gap: 10 }}>
      <T size={13} weight="700" color={colors.textSub}>
        {label} 기록
      </T>
      {editing && !locked ? (
        <View style={{ gap: 8 }}>
          <TextInput
            accessibilityLabel="내용"
            value={value.title}
            maxLength={40}
            onChangeText={(t) => setValue((v) => ({ ...v, title: t }))}
            style={[{ borderWidth: 1, borderColor: colors.borderInput, borderRadius: 10, padding: 10, fontSize: 15 }, noOutline]}
          />
          <TextInput
            accessibilityLabel="금액"
            value={amountText}
            keyboardType="number-pad"
            maxLength={15}
            onChangeText={(t) => {
              const n = parseAmount(t);
              setAmountText(n == null ? "" : won(n));
              if (n != null && n >= 1) setValue((v) => ({ ...v, amount: n }));
            }}
            style={[{ borderWidth: 1, borderColor: colors.borderInput, borderRadius: 10, padding: 10, fontSize: 15 }, noOutline]}
          />
          <Pressable accessibilityRole="button" accessibilityLabel={`날짜 ${whenText(value.date)}, 바꾸기`} onPress={() => setCalendar(true)}>
            <T weight="700" color={colors.brandDark}>
              {whenText(value.date)} 바꾸기
            </T>
          </Pressable>
          {categories.data ? (
            <CategoryPicker
              list={categories.data}
              selected={value.categoryId}
              onSelect={(id) => {
                const c = categories.data!.find((x) => x.id === id);
                if (c) setValue((v) => ({ ...v, categoryId: c.id, categoryName: c.name }));
              }}
            />
          ) : null}
          <CalendarPicker
            visible={calendar}
            value={value.date}
            max={seoulDate()}
            onCancel={() => setCalendar(false)}
            onConfirm={(d: string) => {
              setCalendar(false);
              setValue((v) => ({ ...v, date: d }));
            }}
          />
        </View>
      ) : (
        <View style={{ gap: 2 }}>
          <T size={20} weight="800" num>
            {won(value.amount)}원
          </T>
          <T color={colors.textSub}>
            {value.categoryName} · {whenText(value.date)} · {value.title}
          </T>
        </View>
      )}
      {same && status === "ready" ? (
        <T size={13} color={colors.warn}>
          같은 날 같은 금액 기록이 있어요({same.title}).{confirmSame ? " 한 번 더 누르면 기록해요." : ""}
        </T>
      ) : null}
      {error ? <T color={colors.danger}>{error}</T> : null}
      {status === "done" || status === "cancelled" ? (
        <T color={colors.textMuted}>{status === "done" ? "기록했어요" : "취소했어요"}</T>
      ) : (
        <View style={{ flexDirection: "row", gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Button label={editing ? "완료" : "수정"} variant="neutral" disabled={locked} onPress={() => setEditing((e) => !e)} />
          </View>
          <View style={{ flex: 1 }}>
            <Button label={status === "saving" ? "기록 중" : "기록하기"} disabled={locked || editing} onPress={() => void save()} />
          </View>
          <View style={{ flex: 1 }}>
            <Button label="취소" variant="ghost" disabled={locked} onPress={() => setStatus("cancelled")} />
          </View>
        </View>
      )}
    </Card>
  );
}

/** Fix one existing record. With several candidates the user picks one; the app never guesses. */
export function EditCard({ candidates, change, disabled }: { candidates: TxRef[]; change: EditChange; disabled?: boolean }) {
  const session = useSession();
  const [target, setTarget] = useState<TxRef | null>(candidates.length === 1 ? candidates[0] : null);
  const [status, setStatus] = useState<Status>("ready");
  const [error, setError] = useState("");
  const lock = useRef(false);
  const today = seoulDate();

  const save = async () => {
    if (!target || lock.current || status !== "ready" || disabled) return;
    lock.current = true;
    setStatus("saving");
    setError("");
    const generation = sessionGeneration();
    try {
      // Re-read: the record may have changed since the proposal. Only the asked fields are sent.
      const current = await getTransaction(target.id);
      if (current.type !== target.type) throw new Error("기록이 바뀌었어요. 다시 요청해 주세요.");
      await api(`/transactions/${target.id}`, {
        method: "PATCH",
        body: {
          ...(change.amount !== undefined ? { amount: change.amount } : {}),
          ...(change.title !== undefined ? { title: change.title } : {}),
          ...(change.categoryId !== undefined ? { categoryId: change.categoryId } : {}),
          ...(change.date !== undefined && change.date <= today
            ? { occurredAt: occurredAtFor(change.date, current.occurredAt, new Date()) }
            : {}),
        },
      });
      if (generation !== sessionGeneration()) return;
      session.invalidate();
      setStatus("done");
    } catch (e) {
      if (generation !== sessionGeneration()) return;
      setError(errorText(e));
      setStatus("ready");
    } finally {
      lock.current = false;
    }
  };

  const changes = [
    change.amount !== undefined ? `금액 ${won(change.amount)}원` : "",
    change.title !== undefined ? `내용 ${change.title}` : "",
    change.categoryName !== undefined ? `카테고리 ${change.categoryName}` : "",
    change.date !== undefined ? `날짜 ${whenText(change.date)}` : "",
  ].filter(Boolean);

  return (
    <Card style={{ gap: 10 }}>
      <T size={13} weight="700" color={colors.textSub}>
        기록 수정
      </T>
      {!target ? (
        candidates.map((c) => (
          <Button
            key={c.id}
            variant="neutral"
            label={`${whenText(c.date)} · ${c.title} · ${won(c.amount)}원`}
            disabled={disabled}
            onPress={() => setTarget(c)}
          />
        ))
      ) : (
        <>
          <T color={colors.textSub}>
            {whenText(target.date)} · {target.title} · {won(target.amount)}원
          </T>
          <T weight="800">→ {changes.join(", ")}</T>
        </>
      )}
      {error ? <T color={colors.danger}>{error}</T> : null}
      {status === "done" || status === "cancelled" ? (
        <T color={colors.textMuted}>{status === "done" ? "고쳤어요" : "취소했어요"}</T>
      ) : target ? (
        <View style={{ flexDirection: "row", gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Button label={status === "saving" ? "고치는 중" : "고치기"} disabled={disabled || status !== "ready"} onPress={() => void save()} />
          </View>
          <View style={{ flex: 1 }}>
            <Button label="취소" variant="neutral" disabled={disabled || status !== "ready"} onPress={() => setStatus("cancelled")} />
          </View>
        </View>
      ) : null}
    </Card>
  );
}
