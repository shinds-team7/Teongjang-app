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
type Config = { uri: string; password: string; time: number; failed?: boolean };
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
  const current = await config();
  return current?.failed ? "failed" : current ? "on" : "off";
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
  await writeStorage(AUTO, JSON.stringify({ ...c, time, failed: false }));
  await writeStorage("flexable.lastBackup", new Date(time).toISOString());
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
export async function runBackupIfDue() {
  if (Platform.OS !== "android") return;
  const started = version;
  const c = await config();
  if (started !== version || !c || c.failed || Date.now() - c.time < WEEK) return;
  version++;
  const token = version;
  writing = save(c, token).catch(async () => {
    if (token === version) await writeStorage(AUTO, JSON.stringify({ ...c, failed: true }));
  });
  await writing;
}
