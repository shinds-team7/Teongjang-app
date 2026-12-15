import { router, useLocalSearchParams } from "expo-router";
import { useRef, useState } from "react";
import { View } from "react-native";
import { Button, Card, ConfirmModal, T } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { api } from "./api/client";
import { DateField } from "./DateField";
import { CategoryPicker } from "./CategoryPicker";
import { validDate } from "./occurredAt";
import { scheduledInputError } from "./scheduledInput";
import { useSession } from "./Session";
import { useServerExtensions } from "./serverExtensions";
import type { Category, ScheduledExpense } from "./types";
import {
  ErrorNotice,
  Field,
  Loading,
  MoneyField,
  Page,
  money,
  useResource,
} from "./ui";

const tomorrow = () =>
  new Date(Date.now() + 9 * 3600000 + 86400000).toISOString().slice(0, 10);
export function ScheduledExpensesScreen() {
  const extensions = useServerExtensions();
  const params = useLocalSearchParams<{ date?: string }>();
  const initial =
    params.date && validDate(params.date) ? params.date : tomorrow();
  if (!extensions.available)
    return (
      <Page title="지출 예정 등록">
        {extensions.checking ? (
          <Loading />
        ) : (
          <T>
            지출 예정 기능을 준비하고 있어요. 현재는 거래 기록을 이용해 주세요
          </T>
        )}
      </Page>
    );
  return <ScheduledForm key={initial} initial={initial} />;
}
type Draft = { date: string; amount: number; title: string; category: string };
export function ScheduledDraft({ draft, cancel }: { draft: Draft; cancel: () => void }) {
  const extensions = useServerExtensions();
  if (!extensions.available) return (
    <Page title="지출 예정 등록">
      <T>예정 지출 등록을 사용할 수 없어요.</T>
      <Button label="한 줄 입력으로 돌아가기" onPress={cancel} />
    </Page>
  );
  return <ScheduledForm initial={draft.date} draft={draft} cancel={cancel} />;
}
function ScheduledForm({ initial, draft, cancel }: { initial: string; draft?: Draft; cancel?: () => void }) {
  const [activeDate, setActiveDate] = useState(initial);
  const [date, setDate] = useState(initial);
  const [amount, setAmount] = useState(draft?.amount ?? 0);
  const [title, setTitle] = useState(draft?.title ?? "");
  const [submitted, setSubmitted] = useState(false);
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [remove, setRemove] = useState<ScheduledExpense | null>(null);
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const session = useSession();
  const toast = useToast();
  const categories = useResource<Category[]>("/categories?type=EXPENSE");
  const result = useResource<{ items: ScheduledExpense[] }>(
    `/scheduled-expenses?from=${activeDate}&to=${activeDate}`,
  );
  const selectedCategory = categories.data?.some((c) => c.id === categoryId)
    ? categoryId
    : (categories.data?.find(c => c.name === draft?.category)?.id ?? categories.data?.[0]?.id ?? null);
  const run = async (action: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError(undefined);
    try {
      await action();
      session.invalidate();
    } catch (e) {
      setError(e);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  const save = () => {
    const invalid = scheduledInputError({
      amount,
      title,
      date,
      categoryId: selectedCategory,
    });
    if (invalid) {
      setError(invalid);
      return;
    }
    void run(async () => {
      await api("/scheduled-expenses", {
        method: "POST",
        body: {
          amount,
          categoryId: selectedCategory,
          title: title.trim(),
          date,
        },
      });
      setActiveDate(date);
      setSubmitted(true);
      setAmount(0);
      setTitle("");
      toast("지출 예정을 저장했어요");
    });
  };
  return (
    <Page title="지출 예정 등록">
      {cancel && !submitted && <Button label="한 줄 입력으로 돌아가기" variant="soft" disabled={busy} onPress={cancel} />}
      <Card style={{ gap: 12 }}>
        <T weight="700">미리 기록해 둘 지출</T>
        <T size={13}>
          예정 지출은 실제 거래와 별도로 보관해요. 다음 수입일 전까지의 예정
          금액은 남은 생활비에서 미리 빼 두고 그날 하루 예산에 더해요. 실제로
          쓴 돈은 지출로 직접 기록해 주세요
        </T>
        <MoneyField
          label="예정 금액 (원)"
          value={amount}
          onChange={setAmount}
        />
        <Field
          label="예정 지출 내용"
          value={title}
          onChangeText={setTitle}
          maxLength={40}
          placeholder="예: 친구 생일 선물"
        />
        <DateField label="예정 날짜" value={date} onChange={setDate} />
        <T size={14} weight="700">
          카테고리
        </T>
        <ErrorNotice error={categories.error} retry={categories.retry} />
        {/* 거래 등록의 지출 카테고리와 같은 목록·순서다. 카테고리 추가는 거래 등록·카테고리 관리에서 한다 */}
        <CategoryPicker
          list={categories.data ?? []}
          selected={selectedCategory}
          onSelect={setCategoryId}
          disabled={busy}
        />
        <ErrorNotice error={error} />
        <Button
          label={busy ? "저장 중이에요" : "예정 지출 등록"}
          disabled={busy || !amount || !selectedCategory || !title.trim()}
          onPress={save}
        />
      </Card>
      <T size={18} weight="700">
        {activeDate} 지출 예정
      </T>
      <ErrorNotice error={result.error} retry={result.retry} />
      {result.loading && <Loading />}
      {!result.loading && result.data?.items.length === 0 && (
        <T>등록한 지출 예정이 없어요</T>
      )}
      {!result.loading &&
        result.data?.items.map((item) => (
          <Card key={item.id} style={{ gap: 8 }}>
            <T weight="700">{item.title}</T>
            <T>
              {money(item.amount)}원 · {item.category?.name ?? "카테고리 없음"}
            </T>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <Button
                label={`${item.title} 수정`}
                variant="soft"
                disabled={busy}
                // 수정은 이 등록 화면과 분리된 상세 화면에서 한다
                onPress={() => router.push(scheduledDetailHref(item))}
              />
              <Button
                label={`${item.title} 삭제`}
                variant="ghost"
                disabled={busy}
                onPress={() => setRemove(item)}
              />
            </View>
          </Card>
        ))}
      <ConfirmModal
        visible={!!remove}
        title="지출 예정을 삭제할까요?"
        message="이 예정 기록만 지워져요. 실제로 기록한 거래는 그대로예요"
        confirmLabel="삭제"
        onCancel={() => setRemove(null)}
        onConfirm={() => {
          const item = remove;
          setRemove(null);
          if (item)
            void run(async () => {
              await api(`/scheduled-expenses/${item.id}`, { method: "DELETE" });
            });
        }}
      />
    </Page>
  );
}

/** 예정 지출 한 건의 상세(수정·삭제) 화면 주소. 단건 조회 API가 없어 날짜를 함께 넘긴다 */
export function scheduledDetailHref(item: Pick<ScheduledExpense, "id" | "date">) {
  return {
    pathname: "/scheduled-expenses/[id]" as const,
    params: { id: String(item.id), date: item.date },
  };
}
