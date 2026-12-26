import { createTransaction, updateTransaction, deleteTransaction, type TransactionInput } from "./recordCommands";
import { getCategories, getTransactions } from "./recordQueries";
import { useCategories, useTransaction } from "./recordHooks";
import { randomUUID } from "expo-crypto";
import { router, useLocalSearchParams, useNavigation } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { paymentNative } from "./paymentNotifications/native";
import { View } from "react-native";
import { parsePaymentMessage } from "./paymentNotifications/cards";
import { sharedLookupRange, similarExpense } from "./paymentNotifications/sharedDuplicate";
import { store } from "@/local";
import { merchantCategory } from "@/local/insights";
import { guessCategoryName } from "./receiptImport/guessCategory";
import { Button, Card, ConfirmModal, Segment, T } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { goBack } from "@/components/SubHeader";
import { colors } from "@/theme";
import { sessionGeneration } from "./api/client";
import { CategoryPicker } from "./CategoryPicker";
import { CategorySheet } from "./CategorySheet";
import { DateField } from "./DateField";
import { occurredAtFor, validDate } from "./occurredAt";
import { useSession } from "./Session";
import {
  digits,
  ErrorNotice,
  Field,
  Loading,
  money,
  Page,
  seoulDate,
  toSeoulInput,
} from "./ui";
import type { Category, Kind, Transaction } from "./types";
/** "12월 17일 14:32" */
const seoulDayTime = (iso: string) => {
  const s = toSeoulInput(iso);
  return `${Number(s.slice(5, 7))}월 ${Number(s.slice(8, 10))}일 ${s.slice(11, 16)}`;
};
export function TransactionForm({ id }: { id?: string }) {
  const { date, copy, approval } = useLocalSearchParams<{ date?: string; copy?: string; approval?: string }>();
  const source = id ?? (copy && /^[1-9]\d*$/.test(copy) ? copy : undefined);
  const initialDate =
    date && validDate(date) && date <= seoulDate() ? date : undefined;
  const loaded = useTransaction(source);
  if (source && loaded.error)
    return (
      <Page title="거래 상세">
        <ErrorNotice error={loaded.error} retry={loaded.retry} />
      </Page>
    );
  if (source && !loaded.data) return <Loading />;
  return (
    <Form
      key={id ?? `new:${source ?? ""}:${initialDate ?? "today"}:${approval ?? ""}`}
      sharedId={source ? undefined : approval}
      existing={id ? loaded.data : undefined}
      copied={!id && source ? loaded.data : undefined}
      initialDate={initialDate}
    />
  );
}
function Form({
  sharedId,
  existing,
  copied,
  initialDate,
}: {
  sharedId?: string;
  existing?: Transaction;
  copied?: Transaction;
  initialDate?: string;
}) {
  const session = useSession();
  const toast = useToast();
  const initial = existing ?? copied;
  const [type, setType] = useState<Kind>(initial?.type ?? "EXPENSE");
  const [amount, setAmount] = useState(initial ? String(initial.amount) : "");
  const [categoryId, setCategoryId] = useState<number | null>(
    initial?.categoryId ?? null,
  );
  const [title, setTitle] = useState(initial?.title ?? "");
  const [incomeTitle, setIncomeTitle] = useState("");
  const [approvalTime, setApprovalTime] = useState<string>();
  /** 공유한 승인 문자와 같은 결제로 보이는 기존 지출(닫으면 null) */
  const [similar, setSimilar] = useState<Transaction | null>(null);
  // The form no longer edits memos; an existing one is sent back unchanged.
  const memo = existing?.memo ?? "";
  // Only the day is picked; occurredAtFor() decides the time sent to the server.
  const [date, setDate] = useState(() =>
    existing
      ? toSeoulInput(existing.occurredAt).slice(0, 10)
      : (initialDate ?? seoulDate()),
  );
  // Android에서 승인 문자를 이 앱으로 공유하면 바로 읽어 금액·가맹점·날짜·분류를 채운다(붙여넣기 칸은 없다).
  const shared = useRef<Promise<string | null> | null>(null);
  useEffect(() => {
    if (!sharedId || !paymentNative?.sharedApproval) return;
    let alive = true;
    const generation = sessionGeneration();
    shared.current ??= paymentNative.sharedApproval(sharedId).catch(() => null);
    void shared.current.then(async text => {
      if (!alive || sessionGeneration() !== generation) return;
      if (!text) return toast("공유 시간이 지났어요. 승인 문자를 다시 공유해 주세요", undefined, "top");
      const result = parsePaymentMessage(text, Date.now());
      if (!result.approval) return toast(result.reason, undefined, "top");
      const { amount, title, occurredAt } = result.approval;
      try {
        const choices = await getCategories("EXPENSE");
        const remembered = await store.run(s => merchantCategory(s, title));
        if (!alive || sessionGeneration() !== generation) return;
        setCategoryId(choices.find(c => c.id === remembered)?.id ??
          choices.find(c => c.name === guessCategoryName(title, "EXPENSE"))?.id ?? null);
      } catch {
        // 분류는 직접 고르면 된다
      }
      if (!alive || sessionGeneration() !== generation) return;
      setAmount(String(amount));
      setTitle(title);
      setApprovalTime(occurredAt);
      setDate(occurredAt.slice(0, 10));
      try {
        const { from, to } = sharedLookupRange(occurredAt);
        const { items } = await getTransactions({ from, to });
        if (!alive || sessionGeneration() !== generation) return;
        setSimilar(similarExpense(items, { amount, title, occurredAt }) ?? null);
      } catch {
        if (alive) toast("기존 내역과 중복되지 않는지 확인해 주세요", undefined, "top");
      }
    });
    return () => { alive = false; };
  }, [sharedId, toast]);
  const [sheet, setSheet] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<unknown>();
  const [errorAction, setErrorAction] = useState<"save" | "delete">("save");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const key = useRef<string | null>(null);
  const pending = useRef<TransactionInput | null>(null);
  const [uncertain, setUncertain] = useState(false);
  // 입력하던 내용이 있으면 뒤로 가기 전에 묻는다. 저장·삭제로 떠날 때는 leaving으로 건너뛴다.
  const navigation = useNavigation();
  const leaving = useRef(false);
  const [discard, setDiscard] = useState<() => void>();
  const initialDay = existing ? toSeoulInput(existing.occurredAt).slice(0, 10) : (initialDate ?? seoulDate());
  const dirty = existing
    ? amount !== String(existing.amount) ||
      title !== existing.title ||
      categoryId !== existing.categoryId ||
      type !== existing.type ||
      date !== initialDay
    : !!amount || !!title.trim();
  const dirtyRef = useRef(dirty);
  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);
  useEffect(
    () =>
      navigation.addListener("beforeRemove", (e) => {
        if (leaving.current || !dirtyRef.current) return;
        e.preventDefault();
        setDiscard(() => () => {
          leaving.current = true;
          navigation.dispatch(e.data.action);
        });
      }),
    [navigation],
  );
  const categories = useCategories(type);
  const [added, setAdded] = useState<Category[]>([]);
  const list = [
    ...(categories.data ?? []),
    ...added.filter(
      (c) => c.type === type && !categories.data?.some((x) => x.id === c.id),
    ),
  ];
  // Unlock only on failure: on success the screen is popping, and re-rendering it mid-transition
  // (busy → false) is what left Android on a blank native window.
  const unlock = () => {
    lock.current = false;
    setBusy(false);
  };
  const done = (message: string, undo?: () => void) => {
    session.invalidate();
    toast(message, undo, "top");
    leaving.current = true;
    goBack("/transactions");
  };
  const save = async () => {
    if (lock.current) return;
    setErrorAction("save");
    if (
      !uncertain &&
      (!Number.isInteger(Number(amount)) ||
        Number(amount) < 1 ||
        Number(amount) >= 1e12)
    ) {
      setError("금액은 1원 이상, 1조 미만으로 입력해 주세요");
      return;
    }
    if (
      (!pending.current && !categoryId) ||
      (!uncertain && (
        title.trim().length > 40 ||
        memo.length > 200 ||
        !validDate(date)))
    ) {
      setError("카테고리와 날짜를 확인해 주세요");
      return;
    }
    lock.current = true;
    setBusy(true);
    setError(undefined);
    if (!key.current) key.current = randomUUID();
    const body = pending.current ?? {
      type,
      amount: Number(amount),
      categoryId: categoryId!,
      // A transaction needs a title; an empty one falls back to the category name.
      title:
        // 수입은 제목 칸이 없다. 원래 수입이던 거래만 기존 제목을 두고, 나머지는 카테고리 이름
        (type === "EXPENSE"
          ? title.trim()
          : existing?.type === "INCOME"
            ? existing.title
            : incomeTitle) ||
        list.find((c) => c.id === categoryId)?.name ||
        (type === "INCOME" ? "수입" : "지출"),
      memo,
      occurredAt: occurredAtFor(date, existing?.occurredAt ?? approvalTime, new Date()),
    };
    pending.current = body;
    try {
      const generation = sessionGeneration();
      const saved = existing
        ? await updateTransaction(existing.id, body)
        : await createTransaction(body, key.current);
      if (generation !== sessionGeneration()) return;
      done(existing ? "거래를 수정했어요" : "거래를 기록했어요", existing || !saved?.id ? undefined : async () => {
        if (generation !== sessionGeneration()) return;
        try {
          await deleteTransaction(saved.id);
          if (generation === sessionGeneration()) session.invalidate();
        } catch {
          if (generation === sessionGeneration()) toast("취소 여부를 거래내역에서 확인해 주세요");
        }
      });
    } catch (e) {
      setError(e);
      if (
        !existing &&
        e instanceof Error &&
        "code" in e &&
        (e.code === "NETWORK" || e.code === "TIMEOUT" || e.code === "INTERNAL_ERROR")
      )
        setUncertain(true);
      else {
        pending.current = null;
        setUncertain(false);
      }
      unlock();
    }
  };
  const remove = async () => {
    if (!existing || lock.current) return;
    setConfirm(false);
    setErrorAction("delete");
    lock.current = true;
    setBusy(true);
    setError(undefined);
    try {
      await deleteTransaction(existing.id);
      done("거래를 삭제했어요");
    } catch (e) {
      setError(e);
      unlock();
    }
  };
  const expense = type === "EXPENSE";
  return (
    <Page
      title={existing ? "거래 상세" : "거래 기록"}
      footer={
        <Button
          label={
            busy
              ? "처리 중…"
              : error && errorAction === "save"
                ? "다시 시도"
                : !amount && !uncertain
                  ? "금액을 입력해 주세요"
                  : existing
                    ? "저장하기"
                    : "기록하기"
          }
          disabled={busy || (!amount && !uncertain)}
          onPress={save}
        />
      }
    >
      {/* Keep a real native view: toggling pointerEvents would otherwise flatten/unflatten it and
          reparent the fields while the screen pops, which crashed Android (addViewAt: already has a parent). */}
      <View
        collapsable={false}
        pointerEvents={busy || uncertain ? "none" : "auto"}
        style={{ gap: 12 }}
      >
        {similar && !existing && (
          <Card style={{ backgroundColor: colors.warnSoft, gap: 8 }}>
            <T weight="700" color={colors.warn}>이미 기록된 거래와 비슷해요</T>
            <T size={14}>
              {`기존 기록 · ${similar.title} ${money(similar.amount)}원 · ${seoulDayTime(similar.occurredAt)}`}
            </T>
            <T size={13} color={colors.textSub}>같은 금액을 한 번 더 결제했다면 그대로 기록하세요.</T>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Button label="기존 내역 보기" variant="soft" onPress={() => {
                  leaving.current = true;
                  router.replace(`/transactions/${similar.id}`);
                }} />
              </View>
              <View style={{ flex: 1 }}>
                <Button label="별도 거래로 기록" variant="soft" onPress={() => setSimilar(null)} />
              </View>
            </View>
          </Card>
        )}
        <Segment
          items={[
            { key: "EXPENSE", label: "지출" },
            { key: "INCOME", label: "수입" },
          ]}
          value={type}
          onChange={(next) => {
            setType(next);
            setIncomeTitle("");
            setApprovalTime(undefined);
            setCategoryId(null);
          }}
        />
        <Field
          editable={!busy && !uncertain}
          label="금액"
          hideLabel
          autoFocus={!initial}
          placeholder="금액 입력"
          value={amount ? money(Number(amount)) : ""}
          keyboardType="number-pad"
          onChangeText={(s) => setAmount(digits(s))}
          style={{ minHeight: 64, fontSize: 20, fontWeight: "700" }}
          right={
            <T
              size={20}
              weight="700"
              color={colors.textSub}
              style={{ paddingRight: 10 }}
            >
              원
            </T>
          }
        />
        <T size={14} weight="700" color={colors.textSub}>
          카테고리
        </T>
        {categories.loading && <Loading />}
        <ErrorNotice error={categories.error} retry={categories.retry} />
        <CategoryPicker
          list={list}
          selected={categoryId}
          onSelect={setCategoryId}
          disabled={busy || uncertain}
          onAdd={() => setSheet(true)}
        />
        {/* 수입은 제목 칸 없이 카테고리 이름으로 기록한다(고칠 때는 기존 제목 유지) */}
        {expense && (
          <Field
            editable={!busy && !uncertain}
            label="어디에 썼나요?"
            placeholder="예: 점심 김밥"
            help="비워 두면 카테고리 이름으로 기록해요"
            value={title}
            onChangeText={setTitle}
            maxLength={40}
          />
        )}
        {/* 새 거래는 오늘까지만(미래는 예정 지출). 고칠 때는 기존 날짜를 그대로 둘 수 있게 제한하지 않는다 */}
        <DateField
          label="날짜"
          value={date}
          onChange={setDate}
          max={existing ? undefined : seoulDate()}
        />
      </View>
      {uncertain && (
        <T>저장 여부를 확인하지 못했어요. 같은 내용으로 다시 확인할게요</T>
      )}
      <ErrorNotice error={error} />
      {existing && (
        <Button label="오늘 날짜로 복사" variant="soft" disabled={busy}
          onPress={() => router.push({ pathname: "/transactions/new", params: { copy: String(existing.id) } })} />
      )}
      {existing && (
        <Button
          label={
            error && errorAction === "delete"
              ? "거래 삭제 다시 시도"
              : "거래 삭제"
          }
          variant="neutral"
          style={{ backgroundColor: "#D9DEE7" }}
          disabled={busy}
          onPress={() => setConfirm(true)}
        />
      )}
      <CategorySheet
        visible={sheet}
        onClose={() => setSheet(false)}
        type={type}
        onCreated={(c) => {
          setAdded((x) => [...x, c]);
          setCategoryId(c.id);
        }}
      />
      <ConfirmModal
        visible={confirm}
        title="거래를 삭제할까요?"
        message="삭제한 거래는 되돌릴 수 없어요. 예산에도 바로 반영돼요"
        confirmLabel="삭제"
        onCancel={() => setConfirm(false)}
        onConfirm={remove}
      />
      <ConfirmModal
        visible={!!discard}
        title="입력한 내용을 버릴까요?"
        message="저장하지 않고 나가면 지금 입력한 내용이 사라져요"
        confirmLabel="나가기"
        onCancel={() => setDiscard(undefined)}
        onConfirm={() => {
          const go = discard;
          setDiscard(undefined);
          go?.();
        }}
      />
    </Page>
  );
}
