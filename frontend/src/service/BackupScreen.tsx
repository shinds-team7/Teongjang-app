import { getRandomBytesAsync } from "expo-crypto";
import * as DocumentPicker from "expo-document-picker";
import { Directory, File, Paths } from "expo-file-system";
import { router } from "expo-router";
import { useRef, useState } from "react";
import { Platform } from "react-native";
import { Button, ConfirmModal, T } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { exportRows, type Change } from "@/local";
import { BACKUP_LIMIT, BackupError, checkPassword, countTransactions, sealBackup, unsealBackup } from "@/local/backup";
import { useSession } from "./Session";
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
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState<Change[]>();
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
      setPassword("");
      setAgain("");
      setMessage(`거래 ${countTransactions(rows).toLocaleString("ko-KR")}건과 설정을 백업했어요. 새 기기에서 같은 암호로 복원할 수 있어요.`);
    }, false);
  const pick = () =>
    run(async () => {
      const bytes = await readPicked();
      if (!bytes) return;
      setPending(await unsealBackup(bytes, password));
    }, true);
  const restore = () =>
    run(async () => {
      const rows = pending!;
      setPending(undefined);
      await session.restore(rows);
      setPassword("");
      toast("백업 파일로 복원했어요");
      router.replace("/");
    }, true);
  const valid = checkPassword(password);
  return (
    <Page title="백업·복원">
      <T>
        텅장관리 기록은 이 기기에만 저장돼요. 휴대폰을 바꾸거나 앱을 지우기 전에 백업 파일을 만들어 안전한 곳(클라우드 드라이브 등)에 보관해 주세요.
        파일은 내가 정한 암호로 잠겨요. 암호를 잊으면 누구도 열 수 없어요.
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
      <ConfirmModal
        visible={!!pending}
        title="이 기기의 기록을 바꿀까요?"
        message={`백업 파일의 기록(거래 ${pending ? countTransactions(pending).toLocaleString("ko-KR") : 0}건)으로 지금 기기의 기록 전체를 바꿔요. 지금 기록은 사라져요.`}
        confirmLabel="바꾸고 복원"
        onCancel={() => setPending(undefined)}
        onConfirm={restore}
      />
    </Page>
  );
}
