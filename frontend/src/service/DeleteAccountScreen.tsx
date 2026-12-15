import { router } from "expo-router";
import { useRef, useState } from "react";
import { Linking } from "react-native";
import { Button, ConfirmModal, T } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { errorText } from "./api/client";
import { SUPPORT_EMAIL } from "./config";
import { useSession } from "./Session";
import { ErrorNotice, Field, Page } from "./ui";
const CONFIRM_WORD = "삭제";
/**
 * Deletes every record kept on this device (there is no account since 3.0).
 * publicPage: the web page the store listing links to for data deletion.
 */
export function DeleteAccountScreen({ publicPage = false }: { publicPage?: boolean }) {
  const session = useSession();
  const toast = useToast();
  const [word, setWord] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [error, setError] = useState<unknown>();
  const remove = async () => {
    if (lock.current) return;
    setConfirm(false);
    lock.current = true;
    setBusy(true);
    setError(undefined);
    try {
      await session.clear();
      setWord("");
      router.replace("/");
      toast("이 기기의 모든 기록을 지웠어요");
    } catch (e) {
      setError(errorText(e, true));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  const mail = () =>
    Linking.openURL(`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent("텅장관리 기존 계정 정보 삭제 요청")}`).catch(() =>
      setError(`메일 앱을 열 수 없어요. ${SUPPORT_EMAIL}로 문의해 주세요`),
    );
  if (publicPage)
    return (
      <Page title="기록 삭제 안내">
        <T size={22} weight="800">
          텅장관리 기록은 각 기기에만 저장돼요
        </T>
        <T>
          3.0부터는 가입·로그인이 없고 서버에 가계부 기록을 보관하지 않아요. 앱의 [마이 → 모든 기록 지우기]를 누르거나 앱을 삭제하면 그
          기기의 기록이 모두 지워져요.
        </T>
        <T>
          이전 버전에서 만든 계정의 기록은 3.0으로 업데이트한 휴대폰에서 처음 열 때 그 기기로 옮겨지고, 서버의 정보는 2026년 12월 30일에 삭제돼요. 그 전에 삭제를 원하면 가입한 이메일로 지원 이메일에 요청해 주세요.
          본인 확인 후 처리해 드려요.
        </T>
        <ErrorNotice error={error} />
        <Button label={SUPPORT_EMAIL} variant="ghost" onPress={mail} />
      </Page>
    );
  return (
    <Page title="모든 기록 지우기">
      <T size={22} weight="800">
        이 기기의 기록을 모두 지울까요?
      </T>
      <T>
        예산 설정, 잔액, 수입일, 고정지출, 매달 저축할 돈, 모은 돈 기록, 거래와 카테고리, 예정 지출, 코인·코스튬이 이 기기에서 영구 삭제돼요. 백업
        파일이 없으면 되돌릴 수 없어요.
      </T>
      <Button label="먼저 백업하기" variant="neutral" disabled={busy} onPress={() => router.push("/backup")} />
      <Field
        label={`확인을 위해 '${CONFIRM_WORD}'를 입력해 주세요`}
        value={word}
        onChangeText={setWord}
        placeholder={CONFIRM_WORD}
        autoCapitalize="none"
        autoCorrect={false}
      />
      <ErrorNotice error={error} />
      <Button
        label={busy ? "지우는 중…" : "모든 기록 지우기"}
        disabled={busy || !session.user || word.trim() !== CONFIRM_WORD}
        onPress={() => setConfirm(true)}
      />
      <ConfirmModal
        visible={confirm}
        title="정말 지울까요?"
        message="이 기기의 모든 기록이 즉시 삭제되며 복구할 수 없어요"
        confirmLabel="모두 지우기"
        onCancel={() => setConfirm(false)}
        onConfirm={remove}
      />
    </Page>
  );
}
