import { useState } from "react";
import { View } from "react-native";
import { Button, Card, T } from "@/components/ui";
import { Field } from "./ui";
import { changeLimit, listRoutines, removeTemplate, resolveDue, type Routine, type RecordRow } from "./deviceRecords.android";

export function Routines({ data, rows, fill, run, today, disabled }: {
  data: Awaited<ReturnType<typeof listRoutines>>;
  rows: RecordRow[];
  fill: (item: Routine) => void;
  run: (action: () => Promise<void>) => void;
  today: string;
  disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState("");
  const [limit, setLimit] = useState("");
  const [values, setValues] = useState<Record<string,string>>({});
  const due = data.templates.filter(t => t.due && t.due <= today).length;
  const valid = (s: string) => /^[1-9]\d{0,11}$/.test(s);
  return <Card>
    <Button label={"즐겨찾기 · 매월 반복 · 분류 한도" + (due ? " (" + due + "건 확인)" : "")}
      variant="neutral" onPress={() => setOpen(!open)} />
    {open && <View style={{ gap: 10 }}>
      <T>내역에서 즐겨찾기나 매월 반복을 선택하세요. 반복은 다음 달부터 확인 후 기록해요. 짧은 달에는 말일로 맞춰요.</T>
      {data.templates.map(t => {
        const key = t.id + "-" + t.due;
        const value = values[key] ?? String(t.amount);
        const same = t.matches > 0 && Number(value) === t.amount;
        const ready = !disabled && !same && valid(value);
        return <View key={key} style={{ gap: 6 }}>
          <T weight="700">{t.title} · {t.amount.toLocaleString("ko-KR")}원 · {t.kind === "EXPENSE" ? "지출" : "수입"}</T>
          {!t.due ? <Button label="입력란에 채우기" variant="neutral" disabled={disabled} onPress={() => fill(t)} />
            : <T>매월 {t.anchor}일 · 다음 기록 {t.due}</T>}
          {!!t.due && t.due <= today && <>
            <Field label="이번 금액" keyboardType="number-pad" value={value} maxLength={12}
              onChangeText={v => setValues({ ...values, [key]: v })} />
            {same && <T>같은 날짜와 금액의 기록이 있어요. 기존 기록을 확인한 후 건너뛰세요.</T>}
            <Button label="이번만 기록" disabled={!ready} onPress={() => run(() => resolveDue(t, today, "once", Number(value)))} />
            {Number(value) !== t.amount && <Button label="이번부터 이후 금액도 변경" disabled={!ready}
              onPress={() => run(() => resolveDue(t, today, "future", Number(value)))} />}
            <Button label="이번만 건너뛰기" variant="neutral" disabled={disabled}
              onPress={() => run(() => resolveDue(t, today, "skip", t.amount))} />
          </>}
          <Button label={t.due ? "앞으로 반복 중지" : "즐겨찾기 해제"} variant="ghost" disabled={disabled}
            onPress={() => run(() => removeTemplate(t.id))} />
        </View>;
      })}
      <T weight="700">선택한 달의 분류별 지출</T>
      <T>매월 한도는 비교용이에요. 생활비에서 추가로 차감되지 않아요.</T>
      {data.limits.map(item => {
        const spent = rows.reduce((n,r) => n + (r.kind === "EXPENSE" && r.category === item.category ? r.amount : 0), 0);
        return <View key={item.category}>
          <T>{item.category} · {spent.toLocaleString("ko-KR")}원 / {item.amount.toLocaleString("ko-KR")}원{spent > item.amount ? " 초과" : ""}</T>
          <Button label="한도 해제" variant="ghost" disabled={disabled} onPress={() => run(() => changeLimit(item.category, 0))} />
        </View>;
      })}
      <Field label="분류 이름" maxLength={40} value={category} onChangeText={setCategory} />
      <Field label="매월 한도 (원)" value={limit} maxLength={12} keyboardType="number-pad" onChangeText={setLimit} />
      <Button label="한도 저장" disabled={disabled || !category.trim() || !valid(limit)}
        onPress={() => run(() => changeLimit(category, Number(limit)))} />
    </View>}
  </Card>;
}
