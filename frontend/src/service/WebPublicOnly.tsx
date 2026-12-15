// The public website keeps only the pages the stores link to (privacy, terms, support, record deletion).
// The ledger itself is an app: on the web it opens only in builds made with EXPO_PUBLIC_WEB_APP=1 (E2E).
import { router } from "expo-router";
import { Image, Linking, Pressable, View } from "react-native";
import { Button, T } from "@/components/ui";
import { colors } from "@/theme";

export const WEB_PUBLIC_PATHS = ["/privacy", "/terms", "/support", "/delete-account"];
export const WEB_APP_ENABLED = process.env.EXPO_PUBLIC_WEB_APP === "1";
const PLAY_URL = "https://play.google.com/store/apps/details?id=com.flexable.app";

export function isWebPublicPath(pathname: string) {
  return WEB_PUBLIC_PATHS.includes(pathname.replace(/\/+$/, "") || "/");
}

export function WebAppOnly() {
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, padding: 28, justifyContent: "center", gap: 18, alignItems: "center" }}>
      <Image source={require("../../assets/brand/logo.png")} style={{ width: 64, height: 64 }} />
      <T size={24} weight="800" style={{ textAlign: "center" }}>
        텅장관리는{"\n"}휴대폰 앱으로 이용해 주세요
      </T>
      <T color={colors.textMuted} style={{ textAlign: "center", lineHeight: 23 }}>
        가입 없이 쓰고, 기록은 휴대폰에만 저장돼요.
      </T>
      <View style={{ alignSelf: "stretch", marginTop: 12 }}>
        <Button label="Google Play에서 받기" onPress={() => void Linking.openURL(PLAY_URL)} />
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "center", marginTop: 12 }}>
        {[
          ["이용약관", "/terms"],
          ["개인정보처리방침", "/privacy"],
          ["고객지원", "/support"],
          ["기록 삭제 안내", "/delete-account"],
        ].map(([label, href]) => (
          <Pressable
            key={href}
            accessibilityRole="link"
            accessibilityLabel={label}
            onPress={() => router.push(href as "/terms")}
            style={({ pressed }) => ({ minHeight: 44, paddingHorizontal: 10, justifyContent: "center", opacity: pressed ? 0.6 : 1 })}
          >
            <T size={13} color={colors.textMuted}>
              {label}
            </T>
          </Pressable>
        ))}
      </View>
    </View>
  );
}
