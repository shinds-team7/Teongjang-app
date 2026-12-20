import { colors } from "@/theme";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Platform, View } from "react-native";
import { Button, Card, ConfirmModal, Row, Sheet, SwitchMark, T } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { exportRows, type Change } from "@/local";
import { BackupError, backupSummary, checkPassword, restoreLosesRecent, type BackupSummary } from "@/local/backup";
import { useSession } from "./Session";
import { backupName, pickBackup, readBackup, saveBackup, type Stage } from "./backupFile";
import {
  LAST_BACKUP, automaticFolder, backupDetails, backupPassword, backupReminder, changeAutomaticFolder, disableAutomatic,
  enableAutomatic, folderLabel, reminderEnabled, retryAutomatic, setBackupPassword, type BackupDetails,
} from "./backupSchedule";
import { readStorage, writeStorage } from "./storage";
import { Field, Page } from "./ui";

/** 암호 없는 백업을 처음 만들 때 한 번만 안내한다 */
const PLAIN_OK = "flexable.plainBackupOk";
const PLAIN_NOTICE = "백업 파일을 가진 사람은 가계부 내용을 확인할 수 있어요.";

type Step = Stage | "read" | "restore";
const STEP_TEXT: Record<Step, string> = {
  prepare: "기록을 준비하고 있어요",
  seal: "백업 파일을 만들고 있어요",
  save: "파일을 저장하고 확인하고 있어요",
  read: "파일을 확인하고 있어요",
  restore: "기록을 복원하고 있어요",
};

function failure(e: unknown, restoring: boolean) {
  if (e instanceof BackupError) {
    if (e.reason === "password") return restoring ? "암호가 맞지 않거나 파일이 손상됐어요" : "암호는 10자 이상 128자 이하로 정해 주세요";
    if (e.reason === "size") return "파일이 너무 커요(최대 32MB)";
    if (e.reason === "damaged") return "파일이 손상됐어요. 다른 백업 파일을 골라 주세요";
    return "텅장관리 백업 파일이 아니에요. 파일을 확인해 주세요";
  }
  if ((e as { code?: unknown })?.code === "ERR_BACKUP_NO_SPACE") return "저장 공간이 부족해요. 공간을 비운 뒤 다시 시도해 주세요";
  return restoring ? "파일을 열지 못했어요. 다시 골라 주세요" : "백업 파일을 저장하지 못했어요. 다른 위치에 저장해 보세요";
}

/** 금방 끝나는 작업은 단계를 보여 주지 않는다: 작업이 400ms를 넘기면 그때부터 단계 문구를 띄운다 */
function useDelayed<V>(value: V | null, ms = 400) {
  const active = value !== null;
  const [ready, setReady] = useState(false);
  const [wasActive, setWasActive] = useState(active);
  if (active !== wasActive) {
    setWasActive(active);
    setReady(false);
  }
  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(() => setReady(true), ms);
    return () => clearTimeout(timer);
  }, [active, ms]);
  return active && ready ? value : null;
}

const ANDROID = Platform.OS === "android";
/** 화면에 보일 설정 상태를 한 번에 읽는다 */
async function loadState() {
  const [last, details, folder, password, reminder] = await Promise.all([
    readStorage(LAST_BACKUP),
    ANDROID ? backupDetails() : undefined,
    ANDROID ? automaticFolder() : null,
    backupPassword(),
    ANDROID ? reminderEnabled().catch(() => false) : false,
  ]);
  return { last: last && Number.isFinite(Date.parse(last)) ? last : null, details, folder, locked: password !== null, reminder };
}

const timeText = (iso: string) => new Date(iso).toLocaleString("ko-KR");

/** 기록 전체를 파일로 저장하고, 그 파일로 되살린다(서버가 없어 휴대폰을 바꿀 때 유일한 이전 방법). */
export function BackupScreen() {
  const session = useSession();
  const toast = useToast();
  const android = ANDROID;
  const [lastBackup, setLastBackup] = useState<string | null>(null);
  const [details, setDetails] = useState<BackupDetails>();
  const [folder, setFolder] = useState<string | null>(null);
  const [reminder, setReminder] = useState(false);
  const [locked, setLocked] = useState<boolean>();
  const apply = (state: Awaited<ReturnType<typeof loadState>>) => {
    setLastBackup(state.last);
    setDetails(state.details);
    setFolder(state.folder);
    setLocked(state.locked);
    setReminder(state.reminder);
  };
  const refresh = () => loadState().then(apply);
  useEffect(() => {
    let alive = true;
    void loadState().then((state) => { if (alive) apply(state); }).catch(() => {});
    return () => { alive = false; };
  }, []);
  const automatic = !!details && details.status !== "off";

  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<Step | null>(null);
  const shownStep = useDelayed(step);
  const [message, setMessage] = useState("");
  const lock = useRef(false);
  /** 한 번에 하나만. 실패·취소 뒤에도 버튼이 다시 눌리게 finally에서 푼다 */
  const run = async (action: () => Promise<void>, restoring: boolean, onError?: (text: string) => void) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setMessage("");
    try {
      await action();
    } catch (e) {
      (onError ?? setMessage)(failure(e, restoring));
    } finally {
      lock.current = false;
      setBusy(false);
      setStep(null);
    }
  };

  // 암호 없는 백업 첫 안내: 확인하면 이어서 한다
  const [plainNext, setPlainNext] = useState<() => void>();
  const withPlainNotice = async (next: () => void) => {
    if (locked || (await readStorage(PLAIN_OK))) return next();
    setPlainNext(() => next);
  };

  const backupNow = () => withPlainNotice(() => run(async () => {
    const saved = await saveBackup(backupName(), setStep);
    if (!saved) return;
    setMessage(`거래 ${saved.transactions.toLocaleString("ko-KR")}건과 설정을 백업했어요.`);
    await refresh();
  }, false));

  const toggleAutomatic = () => automatic
    ? run(async () => { await disableAutomatic(); await refresh(); }, false)
    : withPlainNotice(() => run(async () => {
      try {
        if (await enableAutomatic()) setMessage("자동 백업을 켰어요.");
      } finally {
        await refresh();
      }
    }, false));

  // 백업 파일 암호
  const [passwordSheet, setPasswordSheet] = useState(false);
  const [confirmPlain, setConfirmPlain] = useState(false);
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [pwError, setPwError] = useState("");
  const closePasswordSheet = () => { setPasswordSheet(false); setPw(""); setPw2(""); setPwError(""); };

  // 불러오기
  const [pending, setPending] = useState<{ rows: Change[]; file: BackupSummary; current: BackupSummary }>();
  const [lockedFile, setLockedFile] = useState<Uint8Array>();
  const [openPw, setOpenPw] = useState("");
  const [openError, setOpenError] = useState("");
  const compare = async (rows: Change[]) =>
    setPending({ rows, file: backupSummary(rows), current: backupSummary(await exportRows()) });
  const pick = () => run(async () => {
    const bytes = await pickBackup();
    if (!bytes) return;
    setStep("read");
    try {
      await compare(await readBackup(bytes));
    } catch (e) {
      if (e instanceof BackupError && e.reason === "password") {
        setLockedFile(bytes);
        return;
      }
      throw e;
    }
  }, true);
  const openLocked = () => run(async () => {
    setStep("read");
    const rows = await readBackup(lockedFile!, openPw);
    setLockedFile(undefined);
    setOpenPw("");
    setOpenError("");
    await compare(rows);
  }, true, setOpenError);
  const restore = () => run(async () => {
    const rows = pending!.rows;
    setPending(undefined);
    setStep("restore");
    await session.restore(rows);
    toast("백업 파일로 복원했어요");
    router.replace("/");
  }, true);

  return (
    <Page title="백업·복원">
      <View style={{ gap: 4 }}>
        <T size={14} color={colors.textSub}>마지막 백업</T>
        <T size={18} weight="700">{lastBackup ? timeText(lastBackup) : "아직 없어요"}</T>
      </View>
      <Button label="지금 백업하기" disabled={busy || locked === undefined} onPress={() => void backupNow()} />
      {(!!shownStep || !!message) && (
        <T size={14} color={shownStep ? colors.textSub : colors.text} accessibilityLiveRegion="polite">
          {shownStep ? STEP_TEXT[shownStep] : message}
        </T>
      )}

      <Card style={{ padding: 0, overflow: "hidden" }}>
        {android && (
          <Row
            first
            label="자동 백업"
            caption={automatic ? (details!.lastSuccess ? "7일마다 · 최근 3개 보관" : "아직 저장한 파일이 없어요") : undefined}
            accessibilityRole="switch"
            accessibilityState={{ checked: automatic, disabled: busy || !details }}
            aria-checked={automatic}
            disabled={busy || !details || locked === undefined}
            right={<SwitchMark on={automatic} />}
            onPress={() => void toggleAutomatic()}
          />
        )}
        {android && automatic && (
          <Row
            label="백업 폴더"
            value={(folder && folderLabel(folder)) || "선택한 폴더"}
            disabled={busy}
            onPress={() => run(async () => {
              try {
                if (await changeAutomaticFolder()) setMessage("새 폴더에 저장했어요.");
              } finally {
                await refresh();
              }
            }, false)}
          />
        )}
        {android && details?.status === "failed" && (
          <View style={{ paddingHorizontal: 16, paddingBottom: 14, gap: 10 }}>
            <T accessibilityRole="alert" color={colors.danger}>
              {details.folderMissing
                ? "백업 폴더에 접근할 수 없어요. 백업 폴더를 다시 선택해 주세요."
                : `자동 백업을 저장하지 못했어요${details.failedAt ? ` (${timeText(new Date(details.failedAt).toISOString())})` : ""}.`}
            </T>
            {!details.folderMissing && (
              <Button variant="soft" label="다시 시도" disabled={busy} onPress={() => run(async () => {
                try {
                  await retryAutomatic();
                  setMessage("자동 백업을 저장했어요.");
                } finally {
                  await refresh();
                }
              }, false)} />
            )}
          </View>
        )}
        {android && !automatic && (
          <Row
            label="주간 백업 알림"
            accessibilityRole="switch"
            accessibilityState={{ checked: reminder, disabled: busy }}
            aria-checked={reminder}
            disabled={busy}
            right={<SwitchMark on={reminder} />}
            onPress={() => run(async () => {
              const enabled = await backupReminder(!reminder);
              setReminder(enabled);
              if (!reminder && !enabled) setMessage("알림 권한을 허용해 주세요.");
            }, false)}
          />
        )}
        <Row
          first={!android}
          label="백업 파일 암호"
          accessibilityRole="switch"
          accessibilityState={{ checked: !!locked, disabled: busy || locked === undefined }}
          aria-checked={!!locked}
          disabled={busy || locked === undefined}
          right={<SwitchMark on={!!locked} />}
          onPress={() => (locked ? setConfirmPlain(true) : setPasswordSheet(true))}
        />
      </Card>

      <Button label="백업 파일 불러오기" variant="neutral" disabled={busy} onPress={pick} />

      <ConfirmModal
        visible={!!plainNext}
        title="암호 없이 백업할까요?"
        message={PLAIN_NOTICE}
        confirmLabel="계속"
        onCancel={() => setPlainNext(undefined)}
        onConfirm={() => {
          const next = plainNext;
          setPlainNext(undefined);
          void writeStorage(PLAIN_OK, "1").catch(() => {});
          next?.();
        }}
      />
      <ConfirmModal
        visible={confirmPlain}
        title="백업 파일 암호를 끌까요?"
        message={`다음 백업부터 암호 없이 저장해요. ${PLAIN_NOTICE}`}
        confirmLabel="끄기"
        onCancel={() => setConfirmPlain(false)}
        onConfirm={() => {
          setConfirmPlain(false);
          void run(async () => {
            await setBackupPassword(null);
            await writeStorage(PLAIN_OK, "1").catch(() => {});
            await refresh();
          }, false);
        }}
      />
      <Sheet visible={passwordSheet} onClose={closePasswordSheet} title="백업 파일 암호">
        <View style={{ gap: 14 }}>
          <Field label="암호 (10자 이상)" secureTextEntry autoCapitalize="none" autoCorrect={false} maxLength={128}
            value={pw} onChangeText={setPw} editable={!busy} />
          <Field label="암호 확인" secureTextEntry autoCapitalize="none" autoCorrect={false} maxLength={128}
            value={pw2} onChangeText={setPw2} editable={!busy} />
          <T size={13} color={colors.textSub}>암호를 잊으면 이 암호로 만든 백업 파일을 열 수 없어요. 암호는 이 기기 보안 저장소에 보관해요.</T>
          {!!pwError && <T size={13} color={colors.danger} accessibilityRole="alert">{pwError}</T>}
          <Button label="암호 켜기" disabled={busy || !checkPassword(pw) || pw !== pw2}
            onPress={() => run(async () => {
              await setBackupPassword(pw);
              closePasswordSheet();
              await refresh();
            }, false, setPwError)} />
        </View>
      </Sheet>
      <Sheet visible={!!lockedFile} onClose={() => { setLockedFile(undefined); setOpenPw(""); setOpenError(""); }} title="암호가 걸린 백업 파일">
        <View style={{ gap: 14 }}>
          <Field label="백업 암호" secureTextEntry autoCapitalize="none" autoCorrect={false} maxLength={128}
            value={openPw} onChangeText={setOpenPw} editable={!busy} />
          {!!shownStep && lockedFile && <T size={13} color={colors.textSub}>{STEP_TEXT[shownStep]}</T>}
          {!!openError && <T size={13} color={colors.danger} accessibilityRole="alert">{openError}</T>}
          <Button label="열기" disabled={busy || !openPw} onPress={openLocked} />
        </View>
      </Sheet>
      <ConfirmModal
        visible={!!pending}
        title="이 기기의 기록을 바꿀까요?"
        message={pending ? <RestoreCompare {...pending} busy={busy} backupFirst={() => run(async () => {
          const saved = await saveBackup(backupName("-before-restore"), setStep);
          if (!saved) return;
          setMessage(`복원 전에 지금 기록(거래 ${saved.transactions.toLocaleString("ko-KR")}건)을 저장했어요.`);
          await refresh();
        }, false)} /> : ""}
        confirmLabel="바꾸고 복원"
        onCancel={() => setPending(undefined)}
        onConfirm={restore}
      />
    </Page>
  );
}

const dayText = (ms: number | null) => {
  if (ms === null) return "없음";
  const d = new Date(ms + 9 * 3600_000);
  return `${d.getUTCFullYear()}. ${d.getUTCMonth() + 1}. ${d.getUTCDate()}.`;
};

/** 복원 확인 창: 지금 기기와 백업 파일을 나란히 보여 주고, 지금 기록이 더 최신이면 경고한다 */
function RestoreCompare({ file, current, busy, backupFirst }: {
  file: BackupSummary; current: BackupSummary; busy: boolean; backupFirst: () => void;
}) {
  const loses = restoreLosesRecent(current, file);
  const row = (label: string, now: string, backup: string) => (
    <View style={{ flexDirection: "row", paddingVertical: 4 }}>
      <T size={14} color={colors.textSub} style={{ flex: 1.2 }}>{label}</T>
      <T size={14} style={{ flex: 1, textAlign: "right" }}>{now}</T>
      <T size={14} weight="700" style={{ flex: 1, textAlign: "right" }}>{backup}</T>
    </View>
  );
  return (
    <View style={{ gap: 6 }}>
      <T size={14} color={colors.textSub}>백업 파일의 기록으로 이 기기의 기록 전체를 바꿔요. 지금 기록은 사라져요.</T>
      <View style={{ marginTop: 4 }}>
        {row("", "지금 기기", "백업 파일")}
        {row("거래", `${current.transactions.toLocaleString("ko-KR")}건`, `${file.transactions.toLocaleString("ko-KR")}건`)}
        {row("마지막 거래", dayText(current.latest), dayText(file.latest))}
        {row("분류", `${current.categories}개`, `${file.categories}개`)}
      </View>
      {loses && (
        <View style={{ gap: 8, padding: 12, borderRadius: 12, backgroundColor: colors.warnSoft }}>
          <T size={14} weight="700" color={colors.warn}>지금 기기에 백업 파일에 없는 최근 기록이 있어요</T>
          <Button label="지금 기록 먼저 백업하기" variant="soft" disabled={busy} onPress={backupFirst} />
        </View>
      )}
    </View>
  );
}
