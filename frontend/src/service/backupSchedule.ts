import { Platform } from "react-native";
import * as Notifications from "expo-notifications";
import { Directory } from "expo-file-system";
import { getRandomBytesAsync } from "expo-crypto";
import { exportRows } from "@/local";
import { checkPassword, sealBackup } from "@/local/backup";
import { backupNative } from "./backupNative";
import { backupTools } from "./backupTools";
import { ensureChannel, notificationsAllowed } from "./localNotifications";
import { readStorage, writeStorage } from "./storage";

const AUTO = "flexable.autoBackup";
/** 백업 파일 암호(켠 사람만). 없으면 암호 없는 백업(TJP1). 3.0에서는 자동 백업 설정에만 암호가 있었다 */
const PASSWORD = "flexable.backupPassword";
export const LAST_BACKUP = "flexable.lastBackup";
const NOTICE = "backup-weekly";
const WEEK = 7 * 86400000;
/** 실패 뒤 다시 시도하기까지 기다리는 시간. 일시적인 오류는 앱을 다시 열 때 저절로 풀린다 */
const RETRY = 6 * 3600000;
const FAILED_NOTICE = "backup-failed";
/**
 * password: 자동 백업 파일 암호. ""이면 암호 없는 백업. tag: 이 기기가 만든 자동 백업 파일을 알아보는 표시
 * (같은 폴더를 다른 기기와 함께 써도 남의 파일을 지우지 않는다). time: 마지막으로 성공한 시각. failures: 연속 실패 횟수(성공하면 0), failedAt: 마지막 실패 시각,
 * folderMissing: 마지막 실패 때 고른 폴더에 접근할 수 없었는지. failed는 예전 설정과의 호환용.
 */
type Config = {
  uri: string;
  password: string;
  tag?: string;
  time: number;
  failed?: boolean;
  failures?: number;
  failedAt?: number;
  folderMissing?: boolean;
};
let writing: Promise<void> | undefined;
let version = 0;
const config = async (): Promise<Config | null> => JSON.parse(await readStorage(AUTO) ?? "null");

/** 백업 파일 암호. 켜지 않았으면 null. 3.0에서 자동 백업에 넣은 암호도 켠 것으로 본다(사용자가 끄기 전까지 그대로) */
export async function backupPassword(): Promise<string | null> {
  const own = await readStorage(PASSWORD);
  if (own) return own;
  const c = await config();
  return c?.password ? c.password : null;
}
/** 백업 파일 암호를 켜거나(암호) 끈다(null). 자동 백업도 다음 파일부터 같은 설정을 쓴다 */
export async function setBackupPassword(password: string | null) {
  if (password !== null && !checkPassword(password)) throw new Error("Bad password");
  version++;
  await writing?.catch(() => {});
  await writeStorage(PASSWORD, password);
  const c = await config();
  if (c) await writeStorage(AUTO, JSON.stringify({ ...c, password: password ?? "" }));
}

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
/**
 * 이 기기가 만든 자동 백업 파일(teongjang-auto-<tag>-<시각>.tjl)은 최근 3개만 남긴다. 직접 만든 백업
 * (teongjang-backup-…), 다른 기기의 자동 백업, 3.0이 만든 표시 없는 자동 백업(teongjang-auto-<시각>.tjl)은 건드리지 않는다.
 */
export const KEEP_AUTO = 3;
function pruneAuto(uri: string, tag: string) {
  const own = new RegExp("^teongjang-auto-" + tag + "-(\\d+)\\.tjl$");
  try {
    const auto = new Directory(uri)
      .list()
      .map((f) => ({ f, t: Number(own.exec(f.name)?.[1]) }))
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
const newTag = async () => Array.from(await getRandomBytesAsync(4), (b) => b.toString(16).padStart(2, "0")).join("");
async function save(c: Config, started: number) {
  const bytes = await sealBackup(await exportRows(), c.password || null, await backupTools());
  if (version !== started) return;
  const tag = c.tag ?? (await newTag());
  const time = Date.now();
  const file = new Directory(c.uri).createFile("teongjang-auto-" + tag + "-" + time + ".tjl", "application/octet-stream");
  try {
    if (backupNative) await backupNative.write(file.uri, bytes); // writes and reads back natively
    else {
      file.write(bytes);
      const check = await file.bytes();
      if (check.length !== bytes.length || !check.every((v, i) => bytes[i] === v)) throw new Error("Backup not verified");
    }
  } catch (e) {
    try {
      file.delete();
    } catch {
      // 반쯤 쓴 파일을 못 지워도 다음 자동 백업 정리 때 오래된 순으로 지워진다
    }
    throw e;
  }
  if (version !== started) return;
  await writeStorage(AUTO, JSON.stringify({ uri: c.uri, password: c.password, tag, time, failures: 0 }));
  await writeStorage(LAST_BACKUP, new Date(time).toISOString());
  pruneAuto(c.uri, tag);
}
/** 자동 백업을 켠다: 폴더를 한 번 고르고 첫 파일을 저장한다. 암호는 백업 파일 암호 설정을 따른다. 고르기를 취소하면 false */
export async function enableAutomatic() {
  const started = ++version;
  await writing?.catch(() => {});
  let dir: Directory;
  try {
    dir = await Directory.pickDirectoryAsync();
  } catch (e) {
    if (pickerCancelled(e)) return false;
    throw e;
  }
  if (version !== started) return false;
  writing = save({ uri: dir.uri, password: (await backupPassword()) ?? "", time: 0 }, started);
  await writing;
  // 자동 백업이 켜지면 주간 백업 알림은 겹치므로 끈다
  await backupReminder(false).catch(() => {});
  return true;
}
/** 폴더·파일 고르기 화면에서 뒤로 나온 것(오류가 아니다) */
export function pickerCancelled(e: unknown) {
  const code = (e as { code?: unknown })?.code;
  return code === "ERR_PICKER_CANCELLED" || /cancel/i.test(String((e as Error)?.message ?? ""));
}
/** 자동 백업만 끈다. 백업 파일 암호 설정은 남는다(3.0에서 자동 백업에만 있던 암호도 옮겨 둔다) */
export async function disableAutomatic() {
  version++;
  await writing?.catch(() => {});
  const c = await config();
  if (c?.password && !(await readStorage(PASSWORD))) await writeStorage(PASSWORD, c.password);
  await writeStorage(AUTO, null);
}
/**
 * 기록 지우기(forgetPassword: true): 자동 백업·알림·백업 파일 암호를 모두 지운다.
 * 복원(false): 자동 백업·알림만 끈다. 백업 파일 암호는 이용자가 끄기 전까지 남긴다.
 */
export async function clearBackupSchedule(forgetPassword = true) {
  if (forgetPassword) {
    version++;
    await writing?.catch(() => {});
    await writeStorage(PASSWORD, null).catch(() => {});
    if (Platform.OS === "android") await writeStorage(AUTO, null);
  } else if (Platform.OS === "android") await disableAutomatic();
  if (Platform.OS === "android") await backupReminder(false).catch(() => {});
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
/** 백업 화면의 [백업 폴더]. 고른 폴더에 바로 저장해 본다. 취소하면 false(설정 그대로) */
export async function changeAutomaticFolder() {
  await writing?.catch(() => {});
  const c = await config();
  if (!c) return false;
  const started = ++version;
  let dir: Directory;
  try {
    dir = await Directory.pickDirectoryAsync();
  } catch (e) {
    if (pickerCancelled(e)) return false;
    throw e;
  }
  if (version !== started) return false;
  await attempt({ ...c, uri: dir.uri }, false);
  return true;
}
/** 자동 백업 폴더를 사람이 읽을 이름으로(예: "Documents/텅장"). 알 수 없는 곳(클라우드 등)이면 null */
export function folderLabel(uri: string) {
  try {
    const id = decodeURIComponent(uri.split("/tree/")[1] ?? "");
    const path = id.includes(":") ? id.slice(id.indexOf(":") + 1) : "";
    return path || (id.startsWith("primary:") ? "내장 저장공간" : null);
  } catch {
    return null;
  }
}
export async function automaticFolder() {
  return (await config())?.uri ?? null;
}
