/**
 * AI 메이트(3.1, 기기 안 Gemini Nano). 만 18세 이상 확인(처음 한 번, ageGate.ts) → 준비 확인 → 스타일 선택(처음 한 번) → 메뉴 → 대화.
 * - 지원 여부는 AICore 상태로만 판단한다(readiness.ts). 미지원 기기는 안내와 닫기만.
 * - 한 번에 질문 하나. 답변 중 [멈추기], 화면을 떠나거나 앱이 백그라운드로 가면 취소하고 늦은 답은 버린다.
 * - 모델은 말을 이해하고 설명만 한다. 금액은 기기 원장 값으로 카드에 보이고, 저장은 카드 버튼으로만 한다.
 * - 대화는 이 화면에만 있다(영구 저장 없음). 모델에는 이번 질문과 필요한 계산 결과만 넣는다.
 */
import { useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Keyboard, Platform, Pressable, ScrollView, View } from "react-native";
import { goBack } from "@/components/SubHeader";
import { useToast } from "@/components/Toast";
import { Button, T } from "@/components/ui";
import { mateRead } from "@/local";
import { colors } from "@/theme";
import { won } from "@/utils/format";
import { api, ApiError, sessionGeneration } from "../api/client";
import { MyBubble, TypingBubble } from "../chatbot/bubbles";
import { BudgetCard } from "../chatbot/cards";
import { Composer, KeyboardFrame } from "../chatbot/Composer";
import { MATE_KEY, mates, topicIntro, topics, whenText, type MateId, type TopicId } from "../chatbot/model";
import { EnterView, MateSelect, Menu, RoomHeader } from "../chatbot/parts";
import { styles } from "../chatbot/styles";
import { ScheduleCard, type ScheduleSubmit } from "../ScheduleCard";
import { useSession } from "../Session";
import { readStorage, writeStorage } from "../storage";
import type { Category, Today } from "../types";
import { Page, seoulDate } from "../ui";
import type { Card } from "./answer";
import { runTurn } from "./engine";
import type { Cat, PlanDraft } from "./intent";
import { ChangeCard, EditCard, RecordCard, RowsCard, SetupCard } from "./MateCards";
import { nano } from "./nano";
import { NanoError, toNanoError } from "./nanoTypes";
import { fromError, fromStatus, readinessText, type Readiness } from "./readiness";
import { ReportSheet } from "./ReportSheet";
import { ADULT_KEY, ADULT_YES, adultConfirmed, needsAgeCheck } from "./ageGate";

/** ai: an answer from a model turn (can be reported). reported: already reported from this screen. */
type Msg = { id: number; from: "bot" | "me"; text: string; card?: Card; quick?: string[]; used?: boolean; ai?: boolean; reported?: boolean };
type Step = "loading" | "select" | "menu" | "chat";

/**
 * Asks AICore for the state; with `download` (or when a download is already running) starts/follows it.
 * The model is only prepared here, on entering the AI 메이트, never at app start.
 */
async function prepare(set: (r: Readiness) => void, alive: () => boolean, download: boolean): Promise<void> {
  try {
    if (!download) {
      const s = await nano.status();
      if (!alive()) return;
      if (s !== "DOWNLOADING") return set(fromStatus(s));
    }
    set({ kind: "downloading", bytes: 0 });
    let off = () => {};
    off = await nano.download((e) => {
      if (!alive()) return off();
      if (e.state === "progress") set({ kind: "downloading", bytes: e.bytes });
      else if (e.state === "completed") {
        off();
        void prepare(set, alive, false);
      } else if (e.state === "failed") {
        off();
        set(fromError(new NanoError(e.code)));
      }
    });
  } catch (e) {
    if (alive()) set(fromError(toNanoError(e)));
  }
}

export function MateScreen() {
  // Age check first: until it passes, nothing calls Gemini Nano (no status check, download or answer).
  const [gate, setGate] = useState<"loading" | "ask" | "passed">(() =>
    needsAgeCheck({ present: nano.present, os: Platform.OS, version: Platform.Version }) ? "loading" : "passed",
  );
  const [ready, setReady] = useState<Readiness>({ kind: "checking" });
  const alive = useRef(true);
  useEffect(() => {
    if (gate !== "loading") return;
    let live = true;
    readStorage(ADULT_KEY)
      .then((v) => live && setGate(adultConfirmed(v) ? "passed" : "ask"))
      .catch(() => live && setGate("ask"));
    return () => {
      live = false;
    };
  }, [gate]);
  useEffect(() => {
    if (gate !== "passed") return;
    alive.current = true;
    void prepare(setReady, () => alive.current, false);
    return () => {
      alive.current = false;
      void nano.release();
    };
  }, [gate]);
  const check = () => {
    setReady({ kind: "checking" });
    void prepare(setReady, () => alive.current, false);
  };
  const download = () => void prepare(setReady, () => alive.current, true);

  if (gate === "loading") return <Page title="AI 메이트">{null}</Page>;
  if (gate === "ask")
    return (
      <Page title="AI 메이트">
        <View style={{ gap: 12, paddingTop: 8 }}>
          <T size={18} weight="800" accessibilityRole="header">
            AI 메이트는 만 18세 이상만 사용할 수 있어요
          </T>
          <Button
            label="만 18세 이상이에요"
            onPress={() => {
              writeStorage(ADULT_KEY, ADULT_YES).catch(() => {});
              setGate("passed");
            }}
          />
          <Button label="닫기" variant="neutral" onPress={() => goBack("/home")} />
        </View>
      </Page>
    );
  if (ready.kind === "ready") return <Room />;
  const copy = readinessText(ready);
  return (
    <Page title="AI 메이트">
      <View style={{ gap: 12, paddingTop: 8 }}>
        <T size={18} weight="800" accessibilityRole="header">
          {copy.title}
        </T>
        {copy.body ? <T color={colors.textSub}>{copy.body}</T> : null}
        {copy.action ? (
          <Button label={copy.action} onPress={() => (ready.kind === "download" ? download() : check())} />
        ) : null}
        {ready.kind !== "checking" && ready.kind !== "downloading" ? (
          <Button label="닫기" variant="neutral" onPress={() => goBack("/home")} />
        ) : null}
      </View>
    </Page>
  );
}

function errorMessage(e: unknown) {
  if (e instanceof NanoError) {
    const r = fromError(e);
    return r.kind === "retry" ? readinessText(r).title : "AI 메이트를 지금 쓸 수 없어요.";
  }
  if (e instanceof ApiError) return e.message;
  return "답변을 만들지 못했어요. 다시 시도해 주세요.";
}

function Room() {
  const params = useLocalSearchParams<{ question?: string }>();
  const session = useSession();
  const [step, setStep] = useState<Step>("loading");
  const [mate, setMate] = useState<MateId>("ANALYST");
  const [settingsFrom, setSettingsFrom] = useState<"menu" | "chat" | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [busy, setBusy] = useState(false);
  const [streaming, setStreaming] = useState("");
  const list = useRef<Msg[]>([]);
  const nextId = useRef(1);
  const lock = useRef(false);
  const pending = useRef<AbortController | null>(null);
  const plan = useRef<PlanDraft | null>(null);
  const focus = useRef(0);
  const [reporting, setReporting] = useState(false);
  const [reportKey, setReportKey] = useState(0);
  const toast = useToast();

  const update = (fn: (m: Msg[]) => Msg[]) => {
    list.current = fn(list.current);
    setMsgs(list.current);
  };
  const push = (...items: Omit<Msg, "id">[]) => update((m) => [...m, ...items.map((x) => ({ ...x, id: nextId.current++ }))]);

  const cancel = useCallback(() => {
    ++focus.current;
    pending.current?.abort();
    pending.current = null;
    lock.current = false;
    setBusy(false);
    setStreaming("");
  }, []);

  useFocusEffect(useCallback(() => cancel, [cancel]));
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => s !== "active" && cancel());
    return () => sub.remove();
  }, [cancel]);

  useEffect(() => {
    let alive = true;
    readStorage(MATE_KEY)
      .then((v) => {
        if (!alive) return;
        const saved = mates.find((m) => m.id === v?.toUpperCase());
        if (saved) setMate(saved.id);
        setStep(saved ? "menu" : "select");
      })
      .catch(() => alive && setStep("select"));
    return () => {
      alive = false;
    };
  }, []);

  const ask = async (raw: string) => {
    const text = raw.trim().slice(0, 300);
    if (lock.current || !text) return;
    lock.current = true;
    setBusy(true);
    setStep("chat");
    push({ from: "me", text });
    const started = ++focus.current;
    const generation = sessionGeneration();
    const controller = new AbortController();
    pending.current = controller;
    // mine: this question still owns the input lock. stale: its result must not be shown (left, cancelled, data reset).
    const mine = () => started === focus.current;
    const stale = () => !mine() || generation !== sessionGeneration() || controller.signal.aborted;
    try {
      const cats = await api<Category[]>("/categories");
      const categories: Cat[] = cats.map((c) => ({ id: c.id, name: c.name, type: c.type as Cat["type"] }));
      const turn = await runTurn({
        text,
        mate,
        ctx: { today: seoulDate(), categories, pendingPlan: plan.current },
        data: {
          run: mateRead,
          today: () =>
            api<Today>("/budget/today").catch((e) => {
              if (e instanceof ApiError && e.code === "BUDGET_NOT_SET") return null;
              throw e;
            }),
        },
        nano,
        signal: controller.signal,
        onChunk: (s) => !stale() && setStreaming(s),
      });
      if (stale()) return;
      if (turn.answer.card?.kind === "plan") plan.current = turn.answer.card.draft;
      push({ from: "bot", text: turn.reply, card: turn.answer.card, ai: true });
    } catch (e) {
      if (stale()) return;
      push({ from: "bot", text: errorMessage(e), quick: ["다시 시도"] });
    } finally {
      if (mine()) {
        lock.current = false;
        setBusy(false);
        setStreaming("");
        pending.current = null;
      }
    }
  };

  /** 예정 지출은 사용자가 카드의 [반영]·[수정]을 누른 뒤에만 저장한다. */
  const register = async (msgId: number, title: string, s: ScheduleSubmit) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    update((m) => m.map((x) => (x.id === msgId ? { ...x, used: true } : x)));
    const started = focus.current;
    const generation = sessionGeneration();
    const mine = () => started === focus.current;
    const stale = () => !mine() || generation !== sessionGeneration();
    try {
      await api("/scheduled-expenses", { method: "POST", body: { amount: s.amount, categoryId: s.categoryId, title, date: s.date } });
      if (stale()) return;
      plan.current = null;
      session.invalidate();
      let text = `${whenText(s.date)} ${title} ${won(s.amount)}원을 예정 지출로 등록했어요.`;
      try {
        const t = await api<Today>("/budget/today");
        const day = t.dayPlans.find((p) => p.date === s.date);
        text += day ? `\n그날 하루 예산은 ${won(day.budget)}원이에요.` : "\n다음 수입일 이후라 지금 예산에는 아직 반영되지 않아요.";
      } catch {
        // 등록은 끝났으니 예산 숫자만 생략한다
      }
      if (!stale()) push({ from: "bot", text });
    } catch (e) {
      if (!stale()) push({ from: "bot", text: errorMessage(e) });
    } finally {
      if (mine()) {
        lock.current = false;
        setBusy(false);
      }
    }
  };

  const openTopic = (id: TopicId) => {
    const t = topics.find((x) => x.id === id)!;
    if (t.ask) return void ask(t.ask);
    const intro = topicIntro[id as "record" | "plan"];
    setStep("chat");
    push({ from: "bot", text: intro.text, quick: intro.quick });
  };

  const chooseMate = (m: MateId) => {
    setMate(m);
    writeStorage(MATE_KEY, m).catch(() => {});
    const from = settingsFrom;
    setSettingsFrom(null);
    setStep(from === "chat" ? "chat" : "menu");
  };

  if (step === "loading") return <View style={styles.root} />;
  if (step === "select")
    return (
      <MateSelect
        initial={mate}
        onDone={chooseMate}
        onBack={() => {
          if (!settingsFrom) return goBack("/home");
          setStep(settingsFrom);
          setSettingsFrom(null);
        }}
      />
    );
  if (step === "menu")
    return (
      <Menu
        mate={mate}
        initial={params.question?.slice(0, 300)}
        onBack={() => goBack("/home")}
        onSettings={() => {
          setSettingsFrom("menu");
          setStep("select");
        }}
        onTopic={openTopic}
        onSend={(text) => void ask(text)}
      />
    );
  const reportable = msgs
    .filter((m) => m.ai && !m.reported)
    .reverse()
    .map((m) => ({ id: m.id, text: m.text }));
  return (
    <>
      <Chat
        msgs={msgs}
        canReport={reportable.length > 0}
        onReport={() => {
          setReportKey((k) => k + 1);
          setReporting(true);
        }}
        busy={busy}
        streaming={streaming}
        onBack={() => {
          cancel();
          setStep("menu");
        }}
        onSettings={() => {
          setSettingsFrom("chat");
          setStep("select");
        }}
        onStop={cancel}
        onQuick={(msgId, q) => {
          if (lock.current) return;
          update((m) => m.map((x) => (x.id === msgId ? { ...x, used: true } : x)));
          if (q === "다시 시도") {
            const lastMine = [...list.current].reverse().find((x) => x.from === "me");
            if (lastMine) {
              update((m) => m.filter((x) => x.id !== lastMine.id));
              void ask(lastMine.text);
            }
          } else void ask(q);
        }}
        onSchedule={(msgId, title, v) => void register(msgId, title, v)}
        onSend={(text) => void ask(text)}
      />
      <ReportSheet
        key={reportKey}
        visible={reporting}
        answers={reportable}
        onClose={() => setReporting(false)}
        onSent={(id) => {
          update((m) => m.map((x) => (x.id === id ? { ...x, reported: true } : x)));
          setReporting(false);
          toast("신고를 보냈어요", undefined, "top");
        }}
      />
    </>
  );
}

function Chat({
  msgs,
  canReport,
  onReport,
  busy,
  streaming,
  onBack,
  onSettings,
  onStop,
  onQuick,
  onSchedule,
  onSend,
}: {
  msgs: Msg[];
  canReport: boolean;
  onReport: () => void;
  busy: boolean;
  streaming: string;
  onBack: () => void;
  onSettings: () => void;
  onStop: () => void;
  onQuick: (msgId: number, q: string) => void;
  onSchedule: (msgId: number, title: string, v: ScheduleSubmit) => void;
  onSend: (text: string) => void;
}) {
  const scroll = useRef<ScrollView>(null);
  useEffect(() => {
    const sub = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow", () =>
      setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50),
    );
    return () => sub.remove();
  }, []);
  return (
    <KeyboardFrame>
      <RoomHeader onBack={onBack} onSettings={onSettings} report={{ onPress: onReport, disabled: !canReport || busy }} />
      <EnterView style={{ backgroundColor: "#F6F8FC" }}>
        <ScrollView
          ref={scroll}
          style={{ flex: 1 }}
          contentContainerStyle={styles.listContent}
          onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {msgs.map((m) =>
            m.from === "me" ? (
              <MyBubble key={m.id} text={m.text} />
            ) : (
              <View key={m.id} style={[styles.botRow, { flexDirection: "column", alignItems: "stretch", gap: 8 }]}>
                <View style={[styles.bubble, styles.bot]}>
                  <T style={{ lineHeight: 22 }}>{m.text.replace(/\*\*/g, "")}</T>
                </View>
                <CardView msg={m} busy={busy} onSchedule={onSchedule} />
                {m.quick && !m.used ? (
                  <View style={styles.actions}>
                    {m.quick.map((q, i) => (
                      <Pressable
                        key={q}
                        accessibilityRole="button"
                        disabled={busy}
                        onPress={() => onQuick(m.id, q)}
                        style={[styles.action, i === 0 && styles.actionMain, busy && { opacity: 0.5 }]}
                      >
                        <T size={13} weight="700" color={i === 0 ? colors.onBrand : colors.brand}>
                          {q}
                        </T>
                      </Pressable>
                    ))}
                  </View>
                ) : null}
              </View>
            ),
          )}
          {busy ? (
            <View style={[styles.botRow, { flexDirection: "column", alignItems: "flex-start", gap: 8 }]}>
              {streaming ? (
                <View style={[styles.bubble, styles.bot]}>
                  <T style={{ lineHeight: 22 }}>{streaming.replace(/\*\*/g, "")}</T>
                </View>
              ) : (
                <TypingBubble />
              )}
              <Button label="멈추기" variant="neutral" onPress={onStop} style={{ height: 36, paddingHorizontal: 16 }} />
            </View>
          ) : null}
        </ScrollView>
      </EnterView>
      <Composer busy={busy} onSend={onSend} />
    </KeyboardFrame>
  );
}

function CardView({ msg, busy, onSchedule }: { msg: Msg; busy: boolean; onSchedule: (msgId: number, title: string, v: ScheduleSubmit) => void }) {
  const c = msg.card;
  if (!c) return null;
  switch (c.kind) {
    case "budget":
      return <BudgetCard />;
    case "rows":
      return <RowsCard title={c.title} rows={c.rows} note={c.note} />;
    case "change":
      return <ChangeCard data={c} />;
    case "setup":
      return <SetupCard />;
    case "records":
      return (
        <View style={{ gap: 8 }}>
          {c.items.map((d, i) => (
            <RecordCard key={i} draft={d} disabled={busy} />
          ))}
        </View>
      );
    case "edit":
      return <EditCard candidates={c.candidates} change={c.change} disabled={busy} />;
    case "plan":
      return (
        <View style={{ gap: 4 }}>
          <ScheduleCard
            title={c.draft.title}
            categoryName={c.draft.categoryName}
            initial={{ date: c.draft.date, amount: c.draft.amount, categoryId: c.draft.categoryId }}
            disabled={busy}
            done={msg.used}
            onSubmit={(v) => onSchedule(msg.id, c.draft.title, v)}
          />
          {c.basis ? (
            <T size={12} color={colors.textMuted}>
              예상 금액 · {c.basis}
            </T>
          ) : null}
        </View>
      );
  }
}
