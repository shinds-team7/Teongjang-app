/**
 * AI 메이트(3.1, 기기 안 Gemini Nano). 만 18세 이상 확인(처음 한 번, ageGate.ts) → 준비 확인 → 코치 선택(처음 한 번) → 메뉴 → 대화.
 * - 지원 여부는 AICore 상태로만 판단한다(readiness.ts). 미지원 기기는 안내와 닫기만.
 * - 한 번에 질문 하나. 답변 중 입력창 버튼이 멈춤(■)으로 바뀌고, 화면을 떠나거나 앱이 백그라운드로 가면 취소하고 늦은 답은 버린다.
 * - 모델은 말을 이해하고 설명만 한다. 금액은 기기 원장 값으로 카드에 보이고, 저장은 카드 버튼으로만 한다.
 * - 대화는 이 화면에만 있다(영구 저장 없음). 모델에는 이번 질문과 필요한 계산 결과만 넣는다.
 */
import { createPlan } from "../recordCommands";
import { getCategories } from "../recordQueries";
import { useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, AppState, Keyboard, Platform, Pressable, ScrollView, View } from "react-native";
import { goBack } from "@/components/SubHeader";
import { useToast } from "@/components/Toast";
import { Button, T } from "@/components/ui";
import { mateRead } from "@/local";
import { colors } from "@/theme";
import { won } from "@/utils/format";
import { getTodayBudget, ApiError, sessionGeneration } from "../api/client";
import { MyBubble, TypingBubble } from "../chatbot/bubbles";
import { BudgetCard } from "../chatbot/cards";
import { Composer, KeyboardFrame } from "../chatbot/Composer";
import { MATE_KEY, mates, profile, topicIntro, whenText, type MateId, type TopicId } from "../chatbot/model";
import { CoachImage, EnterView, MatePicker, Menu, RoomHeader } from "../chatbot/parts";
import { styles } from "../chatbot/styles";
import { ScheduleCard, type ScheduleSubmit } from "../ScheduleCard";
import { useSession } from "../Session";
import { DAY_KEY, personalDay } from "./anniversary";
import { readStorage, writeStorage } from "../storage";
import { AI_TEST_BUILD, AI_TEST_VERSION } from "../variant";
import { seoulDate } from "../ui";
import type { Card } from "./answer";
import { nextContext, runTurn } from "./engine";
import type { Cat } from "./intent";
import { ChangeCard, EditCard, RecordCard, RowsCard, SetupCard } from "./MateCards";
import { nano } from "./nano";
import { observePreparation, checkPreparation, startPreparation } from "./preparation";
import { NanoError } from "./nanoTypes";
import { fromError, readinessText, type Readiness } from "./readiness";
import { ReportSheet } from "./ReportSheet";
import { ADULT_KEY, ADULT_YES, adultConfirmed, needsAgeCheck } from "./ageGate";

/** ai: an answer from a model turn (can be reported). reported: already reported from this screen. */
type Msg = { author?: MateId; id: number; from: "bot" | "me"; text: string; card?: Card; quick?: string[]; used?: boolean; ai?: boolean; reported?: boolean };
type Step = "loading" | "menu" | "chat";

export function MateScreen() {
  // Age check first: until it passes, nothing calls Gemini Nano (no status check, download or answer).
  const [gate, setGate] = useState<"loading" | "ask" | "passed">(() =>
    needsAgeCheck({ present: nano.present, os: Platform.OS, version: Platform.Version }) ? "loading" : "passed",
  );
  const [ready, setReady] = useState<Readiness>({ kind: "checking" });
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
    return observePreparation(setReady);
  }, [gate]);
  const toast = useToast();
  const close = () => goBack("/home");
  if (gate === "passed" && ready.kind === "ready") return <Room />;
  const ask = gate === "ask";
  const copy = readinessText(ready);
  const action = ask ? "만 18세 이상이에요" : copy.action;
  const confirm = () => {
    if (ask) {
      writeStorage(ADULT_KEY, ADULT_YES).catch(() => {});
      setGate("passed");
    } else if (ready.kind === "download") {
      startPreparation();
      close();
      toast("AI 메이트 준비를 시작했어요.", undefined, "top");
    } else checkPreparation(true);
  };
  return (
    <View style={{ flex: 1, justifyContent: "center", alignItems: "center", padding: 24, backgroundColor: "rgba(12,21,36,0.48)" }}>
      <View accessibilityViewIsModal style={{ backgroundColor: colors.card, width: "100%", maxWidth: 360, padding: 22, borderRadius: 24, gap: 12 }}>
        <T size={19} weight="800" accessibilityRole="header" style={{ textAlign: "center" }}>
          {ask ? "AI 메이트는 만 18세 이상만 사용할 수 있어요" : copy.title}
        </T>
        {!ask && copy.body ? <T color={colors.textSub} style={{ textAlign: "center" }}>{copy.body}</T> : null}
        {AI_TEST_VERSION ? <T size={12} color={colors.textSub} style={{ textAlign: "center" }} selectable>{AI_TEST_VERSION}</T> : null}
        {!ask && ready.kind === "downloading" && <Progress state={ready} />}
        {!ask && ready.kind === "checking" ? <ActivityIndicator color={colors.brand} /> : null}
        {AI_TEST_BUILD && ready.kind === "downloading" ? (
          <T size={12} color={colors.textSub} style={{ textAlign: "center" }} accessibilityLiveRegion="polite">
            {ready.source === "system" ? "기기에서 진행 중" : ready.source === "started" ? "시작 신호 받음" : "시작 신호 대기"}
            {ready.bytes > 0 ? ' · ' + ready.bytes + 'B' : ''}
            {ready.checks ? ' · 확인 ' + ready.checks + '회' : ''}
          </T>
        ) : null}
        {AI_TEST_BUILD && ready.kind === "retry" && ready.diagnostic ? (
          <T size={12} color={colors.textSub} style={{ textAlign: "center" }} selectable>{ready.diagnostic}</T>
        ) : null}
        {action ? <Button label={action} onPress={confirm} /> : null}
        <Button label="닫기" variant="neutral" style={{ backgroundColor: colors.line }} onPress={close} />
      </View>
    </View>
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

function Progress({ state }: { state: { bytes: number; total?: number } }) {
  if (!state.total || state.total < state.bytes) return <ActivityIndicator color={colors.brand} />;
  const percent = Math.floor(100 * state.bytes / state.total);
  return (
    <View style={{ width: "100%", gap: 6 }}>
      <View accessibilityRole="progressbar" accessibilityLabel={percent + "%"} accessibilityValue={{ min: 0, max: 100, now: percent }}
        style={{ height: 6, borderRadius: 3, backgroundColor: colors.line }}>
        <View style={{ width: `${percent}%`, height: 6, borderRadius: 3, backgroundColor: colors.brand }} />
      </View>
      <T style={{ textAlign: "center" }}>{percent}% · 전체 {Math.ceil(state.total / 1000000)}MB</T>
    </View>
  );
}

function Room() {
  const params = useLocalSearchParams<{ question?: string }>();
  const session = useSession();
  const [step, setStep] = useState<Step>("loading");
  const [mate, setMate] = useState<MateId>("ANALYST");
  const [picking, setPicking] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [task, setTask] = useState<"answer" | "save" | null>(null);
  const busy = task !== null;
  const [streaming, setStreaming] = useState("");
  const list = useRef<Msg[]>([]);
  const nextId = useRef(1);
  const lock = useRef(false);
  const pending = useRef<AbortController | null>(null);
  const context = useRef<Partial<ReturnType<typeof nextContext>>>({});
  const focus = useRef(0);
  const [reporting, setReporting] = useState(false);
  const [reportKey, setReportKey] = useState(0);
  const toast = useToast();

  const update = (fn: (m: Msg[]) => Msg[]) => {
    list.current = fn(list.current);
    setMsgs(list.current);
  };
  const push = (...items: Omit<Msg, "id">[]) => update((m) => [...m, ...items.map((x) => ({ ...x, author: x.from === "bot" ? mate : undefined, id: nextId.current++ }))]);

  const cancel = useCallback(() => {
    ++focus.current;
    pending.current?.abort();
    pending.current = null;
    lock.current = false;
    setTask(null);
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
        else setPicking(true);
        setStep("menu");
      })
      .catch(() => {
        if (!alive) return;
        setPicking(true);
        setStep("menu");
      });
    return () => {
      alive = false;
    };
  }, []);

  const ask = async (raw: string) => {
    const text = raw.trim().slice(0, 300);
    if (lock.current || !text) return;
    lock.current = true;
    setTask("answer");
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
      if (__DEV__ && /^\/mate-eval(?: (?:[1-9]|1\d|2[0-3]))?$/.test(text)) {
        const { benchmark } = await import("./benchmark");
        if (stale()) return;
        const result = await benchmark(nano, controller.signal, s => !stale() && setStreaming(s), Number(text.split(" ")[1] ?? 0));
        if (!stale()) push({ from: "bot", text: result });
        return;
      }
      const personal = /생일|기념일/.test(text) ? personalDay(text, await readStorage(DAY_KEY)) : null;
      if (stale()) return;
      if (personal?.reply) {
        context.current = {};
        if (personal.value !== undefined) await writeStorage(DAY_KEY, personal.value);
        if (!stale()) push({ from: "bot", text: personal.reply });
        return;
      }
      const cats = await getCategories();
      const categories: Cat[] = cats.map((c) => ({ id: c.id, name: c.name, type: c.type as Cat["type"] }));
      const turn = await runTurn({
        text: personal?.question ?? text,
        mate,
        ctx: { today: seoulDate(), categories, ...context.current },
        data: {
          run: mateRead,
          today: () =>
            getTodayBudget().catch((e) => {
              if (e instanceof ApiError && e.code === "BUDGET_NOT_SET") return null;
              throw e;
            }),
        },
        nano,
        signal: controller.signal,
        onChunk: (s) => !stale() && setStreaming(s),
      });
      if (stale()) return;
      const a = turn.action;
      context.current = nextContext(turn);
      const proposal = a.kind === "simulate" && a.mode === "spend" && a.date && a.date > seoulDate() && turn.answer.card?.kind === "change"
        ? a.date.slice(0, 4) + "년 " + a.date.slice(5, 7) + "월 " + a.date.slice(8) + "일 " + (a.title ? a.title + " " : "") + a.amount + "원 예정 지출로 등록해 줘" : undefined;
      push({ from: "bot", text: turn.reply, card: turn.answer.card, ai: true, quick: proposal ? [proposal]
        : a.kind === "ask" && a.choice === "budgetOrTotal" ? ["오늘 예산", "이번 달 총지출"]
        : a.kind === "ask" && a.offer ? [a.offer === "today" ? "오늘 예산" : "이번 달 항목별 지출"] : undefined });
    } catch (e) {
      if (stale()) return;
      push({ from: "bot", text: errorMessage(e), quick: ["다시 시도"] });
    } finally {
      if (mine()) {
        lock.current = false;
        setTask(null);
        setStreaming("");
        pending.current = null;
      }
    }
  };

  /** 예정 지출은 사용자가 카드의 [반영]·[수정]을 누른 뒤에만 저장한다. */
  const register = async (msgId: number, title: string, s: ScheduleSubmit) => {
    if (lock.current) return;
    lock.current = true;
    setTask("save");
    update((m) => m.map((x) => (x.id === msgId ? { ...x, used: true } : x)));
    const started = focus.current;
    const generation = sessionGeneration();
    const mine = () => started === focus.current;
    const stale = () => !mine() || generation !== sessionGeneration();
    try {
      await createPlan({ amount: s.amount, categoryId: s.categoryId, title, date: s.date });
      if (stale()) return;
      context.current = {};
      session.invalidate();
      let text = `${whenText(s.date)} ${title} ${won(s.amount)}원을 예정 지출로 등록했어요.`;
      try {
        const t = await getTodayBudget();
        const day = t.dayPlans.find((p) => p.date === s.date);
        text += day ? `\n그날 하루 예산은 ${won(day.budget)}원이에요.` : "\n다음 수입일부터는 지금 예산에 아직 들어가지 않아요.";
      } catch {
        // 등록은 끝났으니 예산 숫자만 생략한다
      }
      if (!stale()) push({ from: "bot", text });
    } catch (e) {
      if (!stale()) push({ from: "bot", text: errorMessage(e) });
    } finally {
      if (mine()) {
        lock.current = false;
        setTask(null);
      }
    }
  };

  const openTopic = (id: TopicId) => {
    if (id === "compare") return void ask("이번 달 지출을 지난달 같은 기간과 비교해 줘");
    const intro = topicIntro[id];
    setStep("chat");
    const text = mate === "ANALYST" ? intro.text : mate === "FRIEND"
      ? { buy: "뭐 사고 싶어? 가격이랑 같이 알려 줘.", save: "얼마 더 모아 보고 싶어? 같이 계산해 보자.", plan: "무슨 약속이야? 언제인지도 알려 줘." }[id]
      : { buy: "뭘 살 건지, 얼마인지 알려 줘.", save: "얼마 더 남길까? 하루 예산이 어떻게 바뀌는지 보자.", plan: "날짜랑 약속부터 알려 줘. 금액도 알면 같이 적어 줘." }[id];
    push({ from: "bot", text, quick: intro.quick });
  };

  const chooseMate = (m: MateId) => {
    setMate(m);
    writeStorage(MATE_KEY, m).catch(() => {});
    setPicking(false);
  };

  if (step === "loading") return <View style={styles.root} />;
  const picker = picking && (
    <MatePicker mate={mate} onPick={chooseMate} onClose={() => setPicking(false)} />
  );
  if (step === "menu")
    return (
      <>
        <View style={picking ? { display: "none" } : styles.root}>
          <Menu
            active={!picking}
            mate={mate}
            initial={params.question?.slice(0, 300)}
            onBack={() => goBack("/home")}
            onSettings={() => { Keyboard.dismiss(); setPicking(true); }}
            onTopic={openTopic}
            onSend={(text) => void ask(text)}
          />
        </View>
        {picker}
      </>
    );
  const reportable = msgs
    .filter((m) => m.ai && !m.reported)
    .reverse()
    .map((m) => ({ id: m.id, text: m.text }));
  return (
    <>
      <View style={picking ? { display: "none" } : styles.root}>
        <Chat
          mate={mate}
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
          onSettings={() => { Keyboard.dismiss(); setPicking(true); }}
          onStop={task === "answer" ? cancel : undefined}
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
      </View>
      {picker}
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
  mate,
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
  mate: MateId;
  msgs: Msg[];
  canReport: boolean;
  onReport: () => void;
  busy: boolean;
  streaming: string;
  onBack: () => void;
  onSettings: () => void;
  onStop?: () => void;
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
      <RoomHeader onBack={onBack} mate={mate} onSettings={onSettings} report={{ onPress: onReport, disabled: !canReport || busy }} />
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
                <Speaker id={m.author ?? mate} />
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
                          {q.endsWith("원 예정 지출로 등록해 줘") ? "예정 지출로 등록" : q}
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
            </View>
          ) : null}
        </ScrollView>
      </EnterView>
      <Composer hint={profile(mate).name + "에게 물어보기"} onStop={onStop} busy={busy} onSend={onSend} />
    </KeyboardFrame>
  );
}

function Speaker({ id }: { id: MateId }) {
  const cat = profile(id);
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
      <View style={{ borderRadius: 15, backgroundColor: cat.tint, overflow: "hidden" }}>
        <CoachImage id={id} side={30} />
      </View>
      <T size={13} weight="800" color={cat.ink}>{cat.name}</T>
    </View>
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
