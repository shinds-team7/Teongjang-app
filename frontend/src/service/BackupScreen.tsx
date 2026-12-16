import { colors } from "@/theme";
import { getRandomBytesAsync } from "expo-crypto";
import * as DocumentPicker from "expo-document-picker";
import { Directory, File, Paths } from "expo-file-system";
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Platform, View } from "react-native";
import { Button, ConfirmModal, T } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { exportRows, type Change } from "@/local";
import { BACKUP_LIMIT, BackupError, backupSummary, checkPassword, countTransactions, restoreLosesRecent, sealBackup, unsealBackup, type BackupSummary } from "@/local/backup";
import { useSession } from "./Session";
import { backupReminder, reminderEnabled, backupDetails, enableAutomatic, disableAutomatic, retryAutomatic, changeAutomaticFolder, type BackupDetails } from "./backupSchedule";
import { readStorage, writeStorage } from "./storage";
import { Field, Page } from "./ui";

function failure(e: unknown, restoring: boolean) {
  if (e instanceof BackupError) {
    if (e.reason === "password") return restoring ? "암호가 맞지 않거나 파일이 손상됐어요" : "암호는 10자 이상 128자 이하로 정해 주세요";
    if (e.reason === "size") return "파일이 너무 커요(최대 32MB)";
    return "텅장관리 백업 파일이 아니에요. 파일을 확인해 주세요";
  }
  return restoring ? "파일을 열지 못했어요. 다시 골라 주세요" : "백업 파일을 저장하지 못했어요. 저장 위치와 용량을 확인해 주세요";
}

async function saveFile(name: string, bytes: Uint8Array) {
  if (Platform.OS === "web") {
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/octet-stream" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return;
  }
  const dir = await Directory.pickDirectoryAsync();
  const file = dir.createFile(name, "application/octet-stream");
  file.write(bytes);
  const saved = await file.bytes();
  if (saved.length !== bytes.length || !saved.every((v, i) => bytes[i] === v)) throw new Error("Write failed");
}

async function readPicked(): Promise<Uint8Array | null> {
  const picked = await DocumentPicker.getDocumentAsync({ type: "*/*", copyToCacheDirectory: true, multiple: false });
  if (picked.canceled) return null;
  const asset = picked.assets[0];
  if ((asset.size ?? 0) > BACKUP_LIMIT) throw new BackupError("size");
  if (asset.file) return new Uint8Array(await asset.file.arrayBuffer());
  const copy = new File(asset.uri);
  try {
    if (copy.size > BACKUP_LIMIT) throw new BackupError("size");
    return await copy.bytes();
  } finally {
    if (copy.uri.startsWith(Paths.cache.uri.replace(/\/$/, "") + "/")) {
      try {
        copy.delete();
      } catch {
        // OS cache cleanup
      }
    }
  }
}

/** 기록 전체를 암호를 건 파일로 저장하고, 그 파일로 되살린다(서버가 없어 휴대폰을 바꿀 때 유일한 이전 방법). */
export function BackupScreen() {
  const session = useSession();
  const toast = useToast();
  const [reminder, setReminder] = useState(false);
  const [details, setDetails] = useState<BackupDetails>();
  const automatic = details?.status ?? "off";
  const refreshAutomatic = () => backupDetails().then(setDetails);
  const [lastBackup, setLastBackup] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    if (Platform.OS === "android") {
      void reminderEnabled().then(v => { if (active) setReminder(v); }).catch(() => {});
      void backupDetails().then(v => { if (active) setDetails(v); }).catch(() => {});
    }
    void readStorage("flexable.lastBackup").then(value => {
      if (active && value && Number.isFinite(Date.parse(value))) setLastBackup(current => current ?? value);
    }).catch(() => {});
    return () => { active = false; };
  }, []);
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState<{ rows: Change[]; file: BackupSummary; current: BackupSummary }>();
  const lock = useRef(false);
  const run = async (action: () => Promise<void>, restoring: boolean) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setMessage("");
    try {
      await action();
    } catch (e) {
      setMessage(failure(e, restoring));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  const backup = () =>
    run(async () => {
      const rows = await exportRows();
      const bytes = await sealBackup(rows, password, getRandomBytesAsync);
      const date = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
      await saveFile(`teongjang-backup-${date}.tjl`, bytes);
      if (Platform.OS === "android") {
        const savedAt = new Date().toISOString();
        setLastBackup(savedAt);
        await writeStorage("flexable.lastBackup", savedAt).catch(() => {});
      }
      setPassword("");
      setAgain("");
      setMessage(`거래 ${countTransactions(rows).toLocaleString("ko-KR")}건과 설정을 백업했어요. 새 기기에서 같은 암호로 복원할 수 있어요.`);
    }, false);
  const pick = () =>
    run(async () => {
      const bytes = await readPicked();
      if (!bytes) return;
      const rows = await unsealBackup(bytes, password);
      setPending({ rows, file: backupSummary(rows), current: backupSummary(await exportRows()) });
    }, true);
  const restore = () =>
    run(async () => {
      const rows = pending!.rows;
      setPending(undefined);
      await session.restore(rows);
      setPassword("");
      toast("백업 파일로 복원했어요");
      router.replace("/");
    }, true);
  const valid = checkPassword(password);
  return (
    <Page title="백업·복원">
      {Platform.OS === "android" && (
        <T>{lastBackup ? "이 기기에서 마지막으로 백업한 시각 " + new Date(lastBackup).toLocaleString("ko-KR") : "이 기기에서 만든 백업 기록이 없어요."}</T>
      )}
      <T>
        텅장관리 기록은 이 기기에만 저장돼요. 휴대폰을 바꾸거나 앱을 지우기 전에 백업 파일을 만들어 안전한 곳(클라우드 드라이브 등)에 보관해 주세요.
        파일은 내가 정한 암호로 잠겨요. 복원할 때 암호를 다시 입력해야 해요.
      </T>
      <Field
        label="백업 암호 (10자 이상)"
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={128}
        value={password}
        onChangeText={setPassword}
        editable={!busy}
      />
      <Field
        label="암호 확인 (새 백업을 만들 때만)"
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={128}
        value={again}
        onChangeText={setAgain}
        editable={!busy}
      />
      <Button
        label={busy ? "처리 중이에요" : "백업 파일 만들기"}
        disabled={busy || !valid || password !== again}
        onPress={backup}
      />
      <Button label="백업 파일로 복원" variant="neutral" disabled={busy || !valid} onPress={pick} />
      <T size={13} accessibilityLiveRegion="polite">
        {message}
      </T>
      {Platform.OS === "android" && <>
        <Button variant="soft" disabled={busy} label={reminder ? "주간 백업 알림 끄기" : "주간 백업 알림 켜기"}
          onPress={() => run(async () => {
            const enabled = await backupReminder(!reminder);
            setReminder(enabled);
            if (!reminder && !enabled) setMessage("알림 권한을 허용해 주세요.");
          }, false)} />
        <T weight="700">선택한 폴더에 주간 자동 백업</T>
        <T>처음 한 번 저장하고 7일이 지난 뒤 앱을 열 때 새 파일을 만들어요. 자동 백업을 켜면 암호와 폴더 위치를 기기 보안 저장소에 보관해요. 끄면 설정은 지워지며 기존 파일은 남아요.</T>
        <T>휴대폰을 잃어버려도 복구하려면 다른 기기에서도 열 수 있는 폴더를 선택하고 암호를 따로 기억해 주세요.</T>
        {details && details.status !== "off" && (
          <T>{details.lastSuccess
            ? "마지막 자동 백업 " + new Date(details.lastSuccess).toLocaleString("ko-KR")
            : "아직 성공한 자동 백업이 없어요."}</T>
        )}
        {details?.status === "failed" && <>
          <T accessibilityRole="alert" color={colors.danger}>
            {details.folderMissing
              ? "백업 폴더에 접근할 수 없어요. 폴더가 지워졌거나 접근 권한이 사라졌을 수 있어요. 폴더를 다시 선택해 주세요."
              : `자동 백업을 ${details.failures}번 연속 저장하지 못했어요. 6시간이 지난 뒤 앱을 열 때 다시 시도해요.`}
            {details.failedAt ? ` (마지막 실패 ${new Date(details.failedAt).toLocaleString("ko-KR")})` : ""}
          </T>
          {!details.folderMissing && <Button variant="soft" label="지금 다시 시도" disabled={busy}
            onPress={() => run(async () => {
              try {
                await retryAutomatic();
                setLastBackup(await readStorage("flexable.lastBackup"));
                setMessage("자동 백업 파일을 저장하고 확인했어요.");
              } finally {
                await refreshAutomatic();
              }
            }, false)} />}
          <Button variant={details.folderMissing ? "primary" : "soft"} label="폴더 다시 선택" disabled={busy}
            onPress={() => run(async () => {
              try {
                await changeAutomaticFolder();
                setLastBackup(await readStorage("flexable.lastBackup"));
                setMessage("새 폴더에 저장하고 확인했어요.");
              } finally {
                await refreshAutomatic();
              }
            }, false)} />
        </>}
        {automatic === "off" ? <Button label="동의하고 암호 저장 · 백업 폴더 선택" variant="soft"
          disabled={busy || !valid || password !== again} onPress={() => run(async () => {
            await enableAutomatic(password);
            await refreshAutomatic();
            setLastBackup(await readStorage("flexable.lastBackup"));
            setPassword(""); setAgain("");
            setMessage("첫 파일을 확인했어요. 주간 자동 백업이 켜졌어요.");
          }, false)} /> : <Button variant="soft" label="자동 백업 끄고 저장된 암호 삭제" disabled={busy}
            onPress={() => run(async () => { await disableAutomatic(); await refreshAutomatic(); }, false)} />}
      </>}
      <ConfirmModal
        visible={!!pending}
        title="이 기기의 기록을 바꿀까요?"
        message={pending ? <RestoreCompare {...pending} busy={busy} backupFirst={() => run(async () => {
          const rows = await exportRows();
          const date = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
          await saveFile(`teongjang-backup-${date}-before-restore.tjl`, await sealBackup(rows, password, getRandomBytesAsync));
          setMessage(`복원 전에 지금 기록(거래 ${countTransactions(rows).toLocaleString("ko-KR")}건)을 이 백업과 같은 암호로 저장했어요.`);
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
