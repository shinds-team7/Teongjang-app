import Ionicons from "@expo/vector-icons/Ionicons";
import { randomUUID } from "expo-crypto";
import { useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, TextInput, View } from "react-native";
import { useToast } from "@/components/Toast";
import { T } from "@/components/ui";
import { store } from "@/local";
import { merchantCategory } from "@/local/insights";
import { colors, font, radius } from "@/theme";
import { sessionGeneration } from "./api/client";
import { dateOf } from "@/local/time";
import { occurredAtFor } from "./occurredAt";
import { quickEntry } from "./quickEntry";
import { createPlan, createTransaction, deletePlan, deleteTransaction } from "./recordCommands";
import { getCategories } from "./recordQueries";
import { useSession } from "./Session";
import { money } from "./ui";

export function QuickEntryField() {
  const [line, setLine] = useState("");
  const [busy, setBusy] = useState(false);
  const [focused, setFocused] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  const toast = useToast();
  const session = useSession();

  async function submit() {
    if (lock.current || !line.trim()) return;
    const now = new Date();
    const draft = quickEntry(line, dateOf(now.getTime()));
    if (!draft) {
      setError("내용과 금액을 띄어 써 주세요. 수입은 오늘까지 기록할 수 있어요.");
      return;
    }
    lock.current = true;
    setBusy(true);
    setError("");
    const generation = sessionGeneration();
    try {
      const type = draft.income ? "INCOME" : "EXPENSE";
      const choices = await getCategories(type);
      const remembered = draft.income ? undefined : await store.run(s => merchantCategory(s, draft.title));
      if (generation !== sessionGeneration()) return;
      const category = choices.find(c => c.id === remembered) ?? choices.find(c => c.name === draft.category)
        ?? choices.find(c => c.name === (draft.income ? "기타 수입" : "기타"));
      if (!category) {
        setError("맞는 카테고리가 없어요. + 버튼에서 직접 골라 주세요.");
        return;
      }
      const body = { title: draft.title, amount: draft.amount, categoryId: category.id };
      const saved = draft.planned
        ? await createPlan({ ...body, date: draft.date })
        : await createTransaction({ ...body, type, occurredAt: occurredAtFor(draft.date, undefined, now) }, randomUUID());
      if (generation !== sessionGeneration()) return;
      setLine("");
      session.invalidate();
      const kind = draft.planned ? "예정" : draft.income ? "수입" : "지출";
      toast(`${draft.date.slice(5).replace("-", "/")} ${kind} · ${category.name} ${money(draft.amount)}원`, async () => {
        if (generation !== sessionGeneration()) return;
        try {
          if (draft.planned) await deletePlan(saved.id);
          else await deleteTransaction(saved.id);
          if (generation === sessionGeneration()) session.invalidate();
        } catch {
          if (generation === sessionGeneration()) toast("기록이 취소됐는지 확인해 주세요.");
        }
      }, "top");
    } catch {
      if (generation === sessionGeneration()) setError("저장을 확인하지 못했어요. 내역을 확인한 뒤 다시 시도해 주세요.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  const enabled = !!line.trim() && !busy;
  return (
    <View style={{ gap: 6 }}>
      <View style={[styles.row, focused && { borderColor: colors.brand }]}>
        <Ionicons name="pencil-outline" size={19} color={focused ? colors.brand : colors.textMuted} />
        <TextInput accessibilityLabel="한 줄 입력" style={styles.input}
          placeholder="점심 12000 또는 내일 약속 3만원" placeholderTextColor={colors.textMuted}
          value={line} maxLength={80} editable={!busy} returnKeyType="send"
          onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
          onChangeText={value => { setLine(value); setError(""); }} onSubmitEditing={submit} />
        <Pressable accessibilityRole="button" accessibilityLabel="바로 기록" disabled={!enabled}
          onPress={submit} style={({ pressed }) => [styles.send, pressed && { opacity: 0.7 }]}>
          {busy ? <ActivityIndicator color={colors.brand} /> :
            <Ionicons name="arrow-up-circle" size={34} color={enabled ? colors.brand : colors.textMuted} />}
        </Pressable>
      </View>
      {!!error && <T size={13} color={colors.warn} accessibilityLiveRegion="polite">{error}</T>}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", backgroundColor: "#fff", minHeight: 52,
    paddingLeft: 14, paddingRight: 3, borderRadius: radius.soft, borderColor: colors.line, borderWidth: 1 },
  input: { flex: 1, minWidth: 0, paddingHorizontal: 8, paddingVertical: 12, fontFamily: font, fontSize: 15, color: colors.text },
  send: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
});
