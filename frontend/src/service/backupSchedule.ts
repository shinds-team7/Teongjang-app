import { Platform } from "react-native";
import * as Notifications from "expo-notifications";
import { Directory } from "expo-file-system";
import { getRandomBytesAsync } from "expo-crypto";
import { exportRows } from "@/local";
import { sealBackup } from "@/local/backup";
import { ensureChannel, notificationsAllowed } from "./localNotifications";
import { readStorage, writeStorage } from "./storage";

const AUTO = "flexable.autoBackup";
const NOTICE = "backup-weekly";
const WEEK = 7 * 86400000;
/** 실패 뒤 다시 시도하기까지 기다리는 시간. 일시적인 오류는 앱을 다시 열 때 저절로 풀린다 */
const RETRY = 6 * 3600000;
const FAILED_NOTICE = "backup-failed";
/**
 * time: 마지막으로 성공한 시각. failures: 연속 실패 횟수(성공하면 0), failedAt: 마지막 실패 시각,
 * folderMissing: 마지막 실패 때 고른 폴더에 접근할 수 없었는지. failed는 예전 설정과의 호환용.
 */
type Config = {
  uri: string;
  password: string;
  time: number;
  failed?: boolean;
  failures?: number;
  failedAt?: number;
  folderMissing?: boolean;
};
let writing: Promise<void> | undefined;
let version = 0;
const config = async (): Promise<Config | null> => JSON.parse(await readStorage(AUTO) ?? "null");

export async function reminderEnabled() {
  return (await Notifications.getAllScheduledNotificationsAsync()).some(r => r.identifier === NOTICE);
}
export async function backupReminder(on: boolean) {
  if (Platform.OS !== "android") return false;
  if (!on) {
    await Notifications.cancelScheduledNotificationAsync(NOTICE);
    return false;
  }
  await ensureChannel(NOTICE, "백업 알림");
  if (!(await notificationsAllowed(true))) return false;
  await Notifications.scheduleNotificationAsync({
    identifier: NOTICE,
    content: { title: "텅장관리", body: "마이에서 이번 주 백업 파일을 확인해 주세요." },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: WEEK / 1000, repeats: true, channelId: NOTICE },
  });
  return true;
}

export async function backupStatus() {
  return (await backupDetails()).status;
}
export type BackupDetails = {
  status: "off" | "on" | "failed";
  /** 마지막 자동 백업 성공 시각(ms). 0이면 아직 없음 */
  lastSuccess: number;
  failedAt?: number;
  failures: number;
  folderMissing: boolean;
};
export async function backupDetails(): Promise<BackupDetails> {
  const c = await config();
  if (!c) return { status: "off", lastSuccess: 0, failures: 0, folderMissing: false };
  const failures = c.failures ?? (c.failed ? 1 : 0);
  return {
    status: failures > 0 ? "failed" : "on",
    lastSuccess: c.time,
    failedAt: c.failedAt,
    failures,
    folderMissing: !!c.folderMissing,
  };
}
function folderReachable(uri: string) {
  try {
    return new Directory(uri).exists !== false;
  } catch {
    return false;
  }
}
/** 연속 실패의 첫 번째에만 기기 알림을 한 번 띄운다(권한이 없으면 조용히 넘어가고 백업 화면에만 표시) */
async function notifyFailure(folderMissing: boolean) {
  try {
    if (!(await notificationsAllowed())) return;
    await ensureChannel(FAILED_NOTICE, "백업 알림");
    await Notifications.scheduleNotificationAsync({
      identifier: FAILED_NOTICE,
      content: {
        title: "자동 백업을 저장하지 못했어요",
        body: folderMissing
          ? "백업 폴더에 접근할 수 없어요. 마이 → 백업·복원에서 폴더를 다시 선택해 주세요."
          : "다음에 앱을 열 때 다시 시도해요. 계속 실패하면 마이 → 백업·복원을 확인해 주세요.",
      },
      trigger: null,
    });
  } catch {
    // 알림을 못 띄워도 실패 기록은 백업 화면에 남는다
  }
}
/** 앱이 만든 자동 백업 파일은 최근 3개만 남긴다. 직접 만든 백업(teongjang-backup-…)은 건드리지 않는다. */
export const KEEP_AUTO = 3;
function pruneAuto(uri: string) {
  try {
    const auto = new Directory(uri)
      .list()
      .map((f) => ({ f, t: Number(/^teongjang-auto-(\d+)\.tjl$/.exec(f.name)?.[1]) }))
      .filter((x) => x.t > 0 && !(x.f instanceof Directory))
      .sort((a, b) => b.t - a.t);
    for (const { f } of auto.slice(KEEP_AUTO)) {
      try {
        f.delete();
      } catch {
        // 지우지 못해도 백업은 성공이다
      }
    }
  } catch {
    // 폴더 목록을 못 읽어도 백업은 성공이다
  }
}
async function save(c: Config, started: number) {
  const bytes = await sealBackup(await exportRows(), c.password, getRandomBytesAsync);
  if (version !== started) return;
  const time = Date.now();
  const file = new Directory(c.uri).createFile("teongjang-auto-" + time + ".tjl", "application/octet-stream");
  file.write(bytes);
  const check = await file.bytes();
  if (check.length !== bytes.length || !check.every((v, i) => bytes[i] === v)) throw new Error("Backup not verified");
  if (version !== started) return;
  await writeStorage(AUTO, JSON.stringify({ uri: c.uri, password: c.password, time, failures: 0 }));
  await writeStorage("flexable.lastBackup", new Date(time).toISOString());
  pruneAuto(c.uri);
}
export async function enableAutomatic(password: string) {
  const started = ++version;
  await writing?.catch(() => {});
  const dir = await Directory.pickDirectoryAsync();
  if (version !== started) return;
  writing = save({ uri: dir.uri, password, time: 0 }, started);
  await writing;
}
export async function disableAutomatic() {
  version++;
  await writing?.catch(() => {});
  await writeStorage(AUTO, null);
}
export async function clearBackupSchedule() {
  if (Platform.OS !== "android") return;
  await disableAutomatic();
  await backupReminder(false).catch(() => {});
}
/** 저장된 암호로 지금 바로 저장한다. folder를 주면 그 폴더로 바꾼다. 실패하면 실패 기록을 남기고 오류를 던진다 */
async function attempt(c: Config, notify: boolean) {
  version++;
  const token = version;
  writing = save(c, token).catch(async (e) => {
    if (token !== version) return;
    const failures = (c.failures ?? (c.failed ? 1 : 0)) + 1;
    const folderMissing = !folderReachable(c.uri);
    await writeStorage(AUTO, JSON.stringify({ ...c, failed: undefined, failures, failedAt: Date.now(), folderMissing }));
    if (notify && failures === 1) await notifyFailure(folderMissing);
    throw e;
  });
  await writing;
}
/** 앱을 열 때 부른다. 7일이 지났으면 저장하고, 실패한 뒤에는 6시간마다 다시 시도한다(멈추지 않는다) */
export async function runBackupIfDue() {
  if (Platform.OS !== "android") return;
  const started = version;
  const c = await config();
  if (started !== version || !c) return;
  const failing = (c.failures ?? (c.failed ? 1 : 0)) > 0;
  const due = failing ? Date.now() - (c.failedAt ?? 0) >= RETRY : Date.now() - c.time >= WEEK;
  if (!due) return;
  await attempt(c, true).catch(() => {});
}
/** 백업 화면의 [지금 다시 시도] */
export async function retryAutomatic() {
  await writing?.catch(() => {});
  const c = await config();
  if (!c) return;
  await attempt(c, false);
}
/** 백업 화면의 [폴더 다시 선택]. 저장된 암호는 그대로 쓴다 */
export async function changeAutomaticFolder() {
  await writing?.catch(() => {});
  const c = await config();
  if (!c) return;
  const started = ++version;
  const dir = await Directory.pickDirectoryAsync();
  if (version !== started) return;
  await attempt({ ...c, uri: dir.uri }, false);
}
