import { useIsFocused } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, ScrollView } from "react-native";
import { Button, Sheet, T } from "@/components/ui";
import { sessionGeneration } from "../api/client";
import { useSession } from "../Session";
import { readStorage, writeStorage } from "../storage";
import { mutatePaymentCollection, paymentNative } from "./native";
import {
  refreshPaymentImport,
  usePaymentImportState,
} from "./usePaymentImport";

const promptKey = (owner: string) => `flexable.paymentSetup.device.seen.${owner}`;

/** The Android grant and the account holder's consent are both required. */
export function PaymentSetup({
  owner,
  onClose,
}: {
  owner: string;
  onClose: () => void;
}) {
  const generation = sessionGeneration();
  const alive = useRef(false);
  const waiting = useRef(false);
  const locked = useRef(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const enable = useCallback(
    async (returning: boolean) => {
      const native = paymentNative;
      const current = () => alive.current && generation === sessionGeneration();
      if (!native || !current() || locked.current || waiting.current) return;
      locked.current = true;
      setBusy(true);
      setMessage("");
      try {
        const status = await native.status(owner);
        if (!current()) return;
        if (status.allowed) {
          await mutatePaymentCollection(
            () => native.configure(owner, true),
            current,
          );
          refreshPaymentImport();
          if (current()) onClose();
        } else if (returning) {
          setMessage(
            "알림 접근이 꺼져 있어요. 설정을 다시 열거나 나중에 켤 수 있어요.",
          );
        } else {
          waiting.current = true;
          // 일부 기기는 설정 열기 Promise가 끝나기 전에 앱 복귀 이벤트를 보낸다.
          void native.openSettings().catch(() => {
            if (!current()) return;
            waiting.current = false;
            setMessage("알림 접근 설정을 열지 못했어요. 휴대폰 설정에서 텅장관리의 알림 접근을 확인해 주세요.");
          });
        }
      } catch {
        waiting.current = false;
        if (current())
          setMessage("자동 기록 설정을 마치지 못했어요. 다시 시도해 주세요.");
      } finally {
        locked.current = false;
        if (current()) setBusy(false);
      }
    },
    [generation, owner, onClose],
  );
  useEffect(() => {
    alive.current = true;
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active" && waiting.current) {
        waiting.current = false;
        void enable(true);
      }
    });
    return () => {
      alive.current = false;
      waiting.current = false;
      sub.remove();
    };
  }, [enable]);
  return (
    <Sheet visible title="카드 결제를 자동으로 기록할까요?" onClose={onClose}>
      <ScrollView contentContainerStyle={{ gap: 12 }}>
        <T>
          신한 SOL페이·삼성카드·현대카드·KB Pay·롯데카드·NH pay의 알림
          제목·본문·시각을 읽어 국내 원화 승인을 지출로 기록해요.
        </T>
        <T>
          대기 알림은 이 기기에 암호화해 최대 200개, 7일간 보관해요. 앱을 열어
          기록하면 원문을 지우고 금액·가맹점·일시·카테고리만 이 기기의 가계부에
          저장해요. 밖으로 보내지 않아요.
        </T>
        <T>
          선택 사항이에요. 나중에 마이에서 켜거나 끌 수 있어요. 끄거나
          모든 기록을 지우면 대기 알림도 지워져요.
        </T>
        {!!message && <T accessibilityLiveRegion="polite">{message}</T>}
        <Button
          label="동의하고 자동 기록 켜기"
          disabled={busy}
          onPress={() => void enable(false)}
        />
        <Button variant="soft" label="나중에" onPress={onClose} />
      </ScrollView>
    </Sheet>
  );
}

export function FirstPaymentSetup({ ready }: { ready: boolean }) {
  const { user } = useSession();
  const owner = user?.onboarded ? String(user.id) : undefined;
  const focused = useIsFocused();
  const state = usePaymentImportState();
  const status = state.owner === owner ? state.status : undefined;
  const enabled = status?.enabled;
  const [offer, setOffer] = useState<string>();
  useEffect(() => {
    if (!owner || !paymentNative || enabled === undefined) return;
    let alive = true;
    if (enabled) {
      void writeStorage(promptKey(owner), "1")
        .then(() => {
          if (alive) setOffer(undefined);
        })
        .catch(() => {});
    } else {
      readStorage(promptKey(owner))
        .then((seen) => {
          if (alive) setOffer(seen ? undefined : owner);
        })
        .catch(() => {});
    }
    return () => {
      alive = false;
    };
  }, [owner, enabled]);
  const close = useCallback(() => {
    setOffer(undefined);
    if (owner) void writeStorage(promptKey(owner), "1").catch(() => {});
  }, [owner]);
  return ready &&
    focused &&
    owner &&
    offer === owner &&
    status &&
    !status.enabled ? (
    <PaymentSetup key={owner} owner={owner} onClose={close} />
  ) : null;
}
