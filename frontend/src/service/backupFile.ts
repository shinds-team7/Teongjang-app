// 직접 만드는 백업 파일과 불러오기. 저장할 곳을 먼저 고르게 하고(취소하면 아무 작업도 하지 않는다),
// 고른 뒤에 기록을 꺼내 파일을 만든다. 무거운 계산은 backupTools(네이티브가 있으면 네이티브).
import * as DocumentPicker from "expo-document-picker";
import { Directory, File, Paths } from "expo-file-system";
import { Platform } from "react-native";
import { exportRows, type Change } from "@/local";
import { BACKUP_LIMIT, BackupError, backupKind, countTransactions, openBackup, sealBackup, unsealBackup } from "@/local/backup";
import { backupNative } from "./backupNative";
import { LAST_BACKUP, backupPassword, pickerCancelled } from "./backupSchedule";
import { backupTools } from "./backupTools";
import { writeStorage } from "./storage";

const MIME = "application/octet-stream";
/** 화면에 보여 줄 지금 단계. prepare: 기록 꺼내기, seal: 파일 만들기(암호화), save: 저장·확인 */
export type Stage = "prepare" | "seal" | "save";

type Target = { write(bytes: Uint8Array): Promise<void>; discard(): Promise<void> };

const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => b[i] === v);

/** 저장할 곳. 뒤로 나오면 null */
async function chooseTarget(name: string): Promise<Target | null> {
  if (Platform.OS === "web") {
    return {
      async write(bytes) {
        const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: MIME }));
        const link = document.createElement("a");
        link.href = url;
        link.download = name;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      },
      async discard() {},
    };
  }
  const native = backupNative;
  if (native) {
    // Android 저장 화면(위치·이름 선택). 폴더 접근 권한 없이 이 파일 하나만 쓸 수 있다
    const uri = await native.create(name, MIME);
    if (!uri) return null;
    return {
      write: async (bytes) => void (await native.write(uri, bytes)),
      discard: async () => void (await native.remove(uri).catch(() => false)),
    };
  }
  // 모듈이 없는 예전 앱 빌드: 예전처럼 폴더를 고르지만, 무거운 작업보다 먼저 고른다
  let dir: Directory;
  try {
    dir = await Directory.pickDirectoryAsync();
  } catch (e) {
    if (pickerCancelled(e)) return null;
    throw e;
  }
  let file: File | undefined;
  return {
    async write(bytes) {
      file = dir.createFile(name, MIME);
      file.write(bytes);
      if (!same(await file.bytes(), bytes)) throw Object.assign(new Error("Saved file differs"), { code: "ERR_BACKUP_VERIFY" });
    },
    async discard() {
      try {
        file?.delete();
      } catch {
        // 지우지 못한 반쪽 파일은 불러올 때 손상된 파일로 걸러진다
      }
    },
  };
}

/** 오늘 날짜(서울)를 넣은 파일 이름 */
export function backupName(suffix = "") {
  const date = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
  return `teongjang-backup-${date}${suffix}.tjl`;
}

/**
 * 백업 파일을 저장한다. 고르기를 취소하면 null(오류 아님). 저장하고 다시 읽어 확인한 뒤에만 마지막 백업 시각을 남긴다.
 * 실패하면 만들다 만 파일을 지운다.
 */
export async function saveBackup(name: string, onStage: (stage: Stage) => void): Promise<{ transactions: number } | null> {
  const target = await chooseTarget(name);
  if (!target) return null;
  try {
    onStage("prepare");
    const [rows, password, tools] = await Promise.all([exportRows(), backupPassword(), backupTools()]);
    onStage("seal");
    const bytes = await sealBackup(rows, password, tools);
    onStage("save");
    await target.write(bytes);
    if (Platform.OS === "android") await writeStorage(LAST_BACKUP, new Date().toISOString()).catch(() => {});
    return { transactions: countTransactions(rows) };
  } catch (e) {
    await target.discard();
    throw e;
  }
}

/** 불러올 파일을 고른다. 취소하면 null. 너무 큰 파일은 읽기 전에 거른다 */
export async function pickBackup(): Promise<Uint8Array | null> {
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

/** 고른 파일을 연다. 암호가 걸린 파일인데 암호가 없으면 BackupError("password") — 화면이 암호를 묻는다 */
export async function readBackup(bytes: Uint8Array, password?: string): Promise<Change[]> {
  const kind = backupKind(bytes);
  if (kind === "unknown") throw new BackupError("file");
  const tools = await backupTools();
  if (kind === "open") return openBackup(bytes, tools);
  if (password === undefined) throw new BackupError("password");
  return unsealBackup(bytes, password, tools);
}
