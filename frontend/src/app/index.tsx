import { Redirect, router } from "expo-router";
import { Image, Pressable, ScrollView, View } from "react-native";
import { Button, T } from "@/components/ui";
import { useSession } from "@/service/Session";
import { ErrorNotice, Loading } from "@/service/ui";
import { colors } from "@/theme";

/** First screen. No sign-up: records stay on this device. */
export default function Start() {
  const s = useSession();
  if (!s.ready) return <Loading />;
  if (s.error) return <ErrorNotice error={s.error} retry={s.retry} />;
  if (s.user?.onboarded) return <Redirect href="/home" />;
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ flexGrow: 1, padding: 16, paddingBottom: 8 }}
      showsVerticalScrollIndicator={false}
    >
      <View style={{ padding: 12, paddingTop: 70, gap: 20, alignItems: "center" }}>
        <Image source={require("../../assets/brand/logo.png")} style={{ width: 64, height: 64 }} />
        <T size={28} weight="800" style={{ textAlign: "center" }}>
          오늘 쓸 수 있는 돈만{"\n"}보여주는 가계부
        </T>
        <T color={colors.textMuted} style={{ textAlign: "center", lineHeight: 23 }}>
          가입 없이 바로 시작해요.{"\n"}입력한 잔액과 기록을 바탕으로 계산하고,{"\n"}기록은 이 기기에만 저장돼요.
        </T>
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
        <View style={{ alignSelf: "stretch", gap: 10, marginTop: 30 }}>
          <Button label="시작하기" onPress={() => router.push("/onboarding")} />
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
