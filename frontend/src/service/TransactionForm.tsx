import { randomUUID } from "expo-crypto";
import { router, useLocalSearchParams, useNavigation } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { paymentNative } from "./paymentNotifications/native";
import { View, TextInput } from "react-native";
import { parsePaymentMessage } from "./paymentNotifications/cards";
import { store } from "@/local";
import { merchantCategory } from "@/local/insights";
import { quickEntry } from "./quickEntry";
import { guessCategoryName } from "./receiptImport/guessCategory";
import { ScheduledDraft } from "./ScheduledExpensesScreen";
import { EntryShortcuts, type EntryMode } from "./EntryShortcuts";
import { Button, ConfirmModal, Segment, T } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { goBack } from "@/components/SubHeader";
import { colors } from "@/theme";
import { api, sessionGeneration } from "./api/client";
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
  useResource,
} from "./ui";
import type { Category, Kind, Transaction } from "./types";
export function TransactionForm({ id }: { id?: string }) {
  const { date, copy, approval } = useLocalSearchParams<{ date?: string; copy?: string; approval?: string }>();
  const source = id ?? (copy && /^[1-9]\d*$/.test(copy) ? copy : undefined);
  const initialDate =
    date && validDate(date) && date <= seoulDate() ? date : undefined;
  const loaded = useResource<Transaction>(source ? `/transactions/${source}` : null);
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
  const [mode, setMode] = useState<EntryMode>();
  const paste = mode === "paste";
  const quick = mode === "quick";
  const [incomeTitle, setIncomeTitle] = useState("");
  const [plan, setPlan] = useState<ReturnType<typeof quickEntry>>();
  const [message, setMessage] = useState("");
  const shared = useRef<Promise<string | null> | null>(null);
  useEffect(() => {
    if (!sharedId || !paymentNative?.sharedApproval) return;
    let alive = true;
    const generation = sessionGeneration();
    shared.current ??= paymentNative.sharedApproval(sharedId).catch(() => null);
    void shared.current.then(text => {
      if (!alive || sessionGeneration() !== generation) return;
      setMode("paste");
      if (text) setMessage(text);
      else toast("공유 시간이 지났어요. 승인 문자를 다시 붙여넣어 주세요");
    });
    return () => { alive = false; };
  }, [sharedId, toast]);
  const [approvalTime, setApprovalTime] = useState<string>();
  // The form no longer edits memos; an existing one is sent back unchanged.
  const memo = existing?.memo ?? "";
  // Only the day is picked; occurredAtFor() decides the time sent to the server.
  const [date, setDate] = useState(() =>
    existing
      ? toSeoulInput(existing.occurredAt).slice(0, 10)
      : (initialDate ?? seoulDate()),
  );
  const [sheet, setSheet] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<unknown>();
  const [errorAction, setErrorAction] = useState<"save" | "delete">("save");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const key = useRef<string | null>(null);
  const pending = useRef<unknown>(null);
  const [uncertain, setUncertain] = useState(false);
  // 입력하던 내용이 있으면 뒤로 가기 전에 묻는다. 저장·삭제로 떠날 때는 leaving으로 건너뛴다.
  const navigation = useNavigation();
  const leaving = useRef(false);
  const [discard, setDiscard] = useState<() => void>();
  const initialDay = existing ? toSeoulInput(existing.occurredAt).slice(0, 10) : (initialDate ?? seoulDate());
  // 한 줄 입력이 예정 지출로 넘어가면(plan) 그 화면이 따로 저장하므로 묻지 않는다.
  const dirty = plan
    ? false
    : existing
    ? amount !== String(existing.amount) ||
      title !== existing.title ||
      categoryId !== existing.categoryId ||
      type !== existing.type ||
      date !== initialDay
    : !!amount || !!title.trim() || !!message.trim();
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
  const categories = useResource<Category[]>(`/categories?type=${type}`);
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
      !uncertain &&
      (!categoryId ||
        title.trim().length > 40 ||
        memo.length > 200 ||
        !validDate(date))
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
      categoryId,
      // The server needs a title; an empty one falls back to the category name.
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
      const saved = await api<Transaction>(existing ? `/transactions/${existing.id}` : "/transactions", {
        method: existing ? "PATCH" : "POST",
        body,
        key: existing ? undefined : key.current,
      });
      if (generation !== sessionGeneration()) return;
      done(existing ? "거래를 수정했어요" : "거래를 기록했어요", existing || !saved?.id ? undefined : async () => {
        if (generation !== sessionGeneration()) return;
        try {
          await api(`/transactions/${saved.id}`, { method: "DELETE" });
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
      await api(`/transactions/${existing.id}`, { method: "DELETE" });
      done("거래를 삭제했어요");
    } catch (e) {
      setError(e);
      unlock();
    }
  };
  const expense = type === "EXPENSE";
  if (plan) return <ScheduledDraft draft={plan} cancel={() => setPlan(undefined)} />;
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
        <Segment
          items={[
            { key: "EXPENSE", label: "지출" },
            { key: "INCOME", label: "수입" },
          ]}
          value={type}
          onChange={(next) => {
            setType(next);
            setIncomeTitle("");
            setMode(undefined);
            setMessage("");
            setApprovalTime(undefined);
            setCategoryId(null);
          }}
        />
        {!existing && type === "EXPENSE" && !amount && !title && (
          <View style={{ gap: 8 }}>
            <EntryShortcuts mode={mode} onToggle={(next) => {
              setMessage("");
              setMode(mode === next ? undefined : next);
            }} />
            {quick && <>
              <Field label="한 줄 입력 · 지출 또는 수입" placeholder="어제 택시 8500 또는 월급 250만원" value={message}
                onChangeText={setMessage} maxLength={80} />
              <Button variant="soft" label="입력 내용 확인" disabled={!message.trim() || categories.loading}
                onPress={async () => {
                  const draft = quickEntry(message, seoulDate(), date);
                  if (!draft) return toast("내용과 금액을 띄어 써 주세요. 수입은 오늘까지 기록할 수 있어요.", undefined, "top");
                  if (draft.planned) return setPlan(draft);
                  const generation = sessionGeneration();
                  try {
                    const choices = draft.income ? await api<Category[]>("/categories?type=INCOME") : list;
                    const remembered = draft.income ? undefined : await store.run(s => merchantCategory(s, draft.title));
                    if (generation !== sessionGeneration()) return;
                    if (draft.income) { setType("INCOME"); setIncomeTitle(draft.title); }
                    setCategoryId(choices.find(c => c.id === remembered)?.id ?? choices.find(c => c.name === draft.category)?.id ?? null);
                  } catch (e) { setError(e); return; }
                  setDate(draft.date);
                  setTitle(draft.title);
                  setAmount(String(draft.amount));
                  setApprovalTime(undefined);
                  setMessage("");
                  setMode(undefined);
                }} />
            </>}
            {paste && <>
              <TextInput multiline autoCorrect={false} value={message}
                onChangeText={setMessage} accessibilityLabel="결제 문자"
                placeholder="카드 승인 문자 한 건을 붙여넣으세요"
                style={{ padding: 12, minHeight: 90, backgroundColor: "#f4f5f7", color: "#222", borderRadius: 12 }} />
              <Button label="금액과 가맹점 불러오기" disabled={!message.trim()} onPress={() => {
                const result = parsePaymentMessage(message, Date.now());
                if (!result.approval) return toast(result.reason, undefined, "top");
                const { amount, title, occurredAt } = result.approval;
                setCategoryId(list.find(c => c.name === guessCategoryName(title, "EXPENSE"))?.id ?? null);
                setAmount(String(amount));
                setTitle(title);
                setApprovalTime(occurredAt);
                setDate(occurredAt.slice(0, 10));
                setMessage("");
                setMode(undefined);
                toast("기존 내역과 중복되지 않는지 확인해 주세요", undefined, "top");
              }} />
            </>}
          </View>
        )}
        <Field
          editable={!busy && !uncertain}
          label="금액"
          hideLabel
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
          trailing={
            <Button
              label="+ 추가"
              variant="soft"
              style={{ width: "30%" }}
              onPress={() => setSheet(true)}
            />
          }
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
