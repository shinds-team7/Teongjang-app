// app.json is the app's config. This file only changes it for the AI 메이트 test build
// (EAS profile "ai-preview", APP_VARIANT=ai-preview): a separate app that installs next to 텅장관리,
// with its own package, ledger, runtime and update channel, and Google's test ads.
// Without APP_VARIANT the config is app.json as is (production and every other profile).
import type { ConfigContext, ExpoConfig } from "expo/config";

const AI_PREVIEW = process.env.APP_VARIANT === "ai-preview";
/** Google's sample AdMob app id (test ads only). */
const TEST_ADMOB_APP_ID = "ca-app-pub-3940256099942544~3347511713";

export default ({ config }: ConfigContext): ExpoConfig => {
  const base = config as ExpoConfig;
  if (!AI_PREVIEW) return base;
  return {
    ...base,
    name: "텅장관리 AI 테스트",
    version: "3.1.0",
    scheme: "flexable-aipreview",
    android: {
      ...base.android,
      package: "com.flexable.app.aipreview",
      // Not "3.1.0": updates for the real 3.1.0 never reach this test build, and the other way round.
      runtimeVersion: "3.1.0-ai-preview",
    },
    plugins: (base.plugins ?? []).map((p) =>
      Array.isArray(p) && p[0] === "react-native-google-mobile-ads" ? [p[0], { ...p[1], androidAppId: TEST_ADMOB_APP_ID }] : p,
    ),
    extra: { ...base.extra, appVariant: "ai-preview" },
  };
};
