import { useState } from "react";
import { Redirect, router } from "expo-router";
import { Image, Pressable, ScrollView, View } from "react-native";
import { Button, ConfirmModal, T } from "@/components/ui";
import { useSession } from "@/service/Session";
import { ErrorNotice, Loading } from "@/service/ui";
import { colors } from "@/theme";

/** First screen. No sign-up: records stay on this device. */
export default function Start() {
  const s = useSession();
  const [intent, setIntent] = useState<"record" | "quick" | "full">();
  const [startError, setStartError] = useState<unknown>();
  if (!s.ready) return <Loading />;
  if (s.error) return <ErrorNotice error={s.error} retry={s.retry} />;
  if (s.user?.onboarded) return <Redirect href="/home" />;
  if (s.recording) return <Redirect href="/transactions" />;
  const begin = (kind: "record" | "quick" | "full") => {
    if (kind === "record") void s.startRecording().catch(setStartError);
    else router.push(kind === "quick" ? "/home" : "/onboarding");
  };
  const choose = (kind: "record" | "quick" | "full") => s.legacy === "failed" ? setIntent(kind) : begin(kind);
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ flexGrow: 1, padding: 16, paddingBottom: 8 }}
      showsVerticalScrollIndicator={false}
    >
      <View style={{ padding: 12, paddingTop: 36, gap: 20, alignItems: "center" }}>
        <Image source={require("../../assets/brand/logo.png")} style={{ width: 64, height: 64 }} />
        <T size={28} weight="800" style={{ textAlign: "center" }}>
          오늘 쓸 수 있는 돈만{"\n"}보여주는 가계부
        </T>
        <T color={colors.textMuted} style={{ textAlign: "center", lineHeight: 23 }}>
          가입 없이 바로 시작해요.{"\n"}입력한 잔액과 기록을 바탕으로 계산하고,{"\n"}기록은 이 기기에만 저장돼요.
        </T>
        {s.legacy === "expired" && (
          <T accessibilityRole="alert" color={colors.textMuted}>
            이전 버전의 로그인 정보가 만료되었거나 계정을 확인할 수 없어 예전 기록을 옮기지 못했어요. 백업 파일이 있다면 아래에서 복원해 주세요.
          </T>
        )}
        {s.legacy === "failed" ? (
          <View
            accessibilityRole="alert"
            style={{ alignSelf: "stretch", gap: 10, padding: 16, borderRadius: 16, backgroundColor: colors.warnSoft }}
          >
            <T weight="700">예전 기록을 아직 옮기지 못했어요</T>
            <T size={14} color={colors.textMuted} style={{ lineHeight: 21 }}>
              이전 버전에서 쓰던 기록을 이 기기로 옮기려면 인터넷에 연결한 뒤 다시 시도해 주세요. 새로 시작하면 예전 기록은 옮겨지지 않아요.
            </T>
            <Button label="다시 시도" onPress={s.retry} />
          </View>
        ) : null}
        <View style={{ alignSelf: "stretch", gap: 10, marginTop: 14 }}>
          <Button label="바로 기록하기" onPress={() => choose("record")} />
          <ErrorNotice error={startError} />
          <ConfirmModal visible={!!intent} title="기존 기록 없이 시작할까요?"
            message="새로 시작하면 이전 버전의 기록을 이 휴대폰으로 자동 이전할 수 없어요. 기록을 옮기려면 취소한 뒤 다시 시도해 주세요."
            confirmLabel="새로 시작하기" onCancel={() => setIntent(undefined)}
            onConfirm={() => { if (intent) begin(intent); setIntent(undefined); }} />
          <Button label="생활비 간편 설정" variant="neutral" style={{ backgroundColor: "white", borderWidth: 1, borderColor: colors.brand }} onPress={() => choose("quick")} />
          <Button variant="neutral" label="고정지출·저축까지 설정하기" onPress={() => choose("full")} />
          <Button label="백업 파일로 복원하기" variant="ghost" onPress={() => router.push("/backup")} />
          <T size={12} color={colors.textMuted} style={{ textAlign: "center", lineHeight: 18, marginTop: 6 }}>
            시작하면 이용약관과 개인정보처리방침에 동의하는 것으로 봐요.{"\n"}만 14세 이상만 이용할 수 있어요.
          </T>
        </View>
      </View>
      <View style={{ flex: 1, minHeight: 24 }} />
      <View style={{ flexDirection: "row", justifyContent: "center", alignItems: "center", flexWrap: "wrap" }}>
        <FooterLink label="이용약관" onPress={() => router.push("/terms")} />
        <T size={13} color={colors.textFaint} aria-hidden>
          ·
        </T>
        <FooterLink label="개인정보처리방침" onPress={() => router.push("/privacy")} />
      </View>
    </ScrollView>
  );
}
function FooterLink({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({ minHeight: 44, paddingHorizontal: 8, justifyContent: "center", opacity: pressed ? 0.6 : 1 })}
    >
      <T size={13} color={colors.textMuted}>
        {label}
      </T>
    </Pressable>
  );
}
