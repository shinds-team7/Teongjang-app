// ai-preview installs separately. ai-internal updates the existing Play app and keeps its ledger.
// Without APP_VARIANT the config is app.json as is (production and every other profile).
import type { ConfigContext, ExpoConfig } from "expo/config";

const AI_PREVIEW = process.env.APP_VARIANT === "ai-preview";
const AI_INTERNAL = process.env.APP_VARIANT === "ai-internal";
/** Google's sample AdMob app id (test ads only). */
const TEST_ADMOB_APP_ID = "ca-app-pub-3940256099942544~3347511713";

export default ({ config }: ConfigContext): ExpoConfig => {
  const base = config as ExpoConfig;
  if (!AI_PREVIEW && !AI_INTERNAL) return base;
  return {
    ...base,
    name: AI_PREVIEW ? "텅장관리 AI 테스트" : base.name,
    version: "3.1.0",
    scheme: AI_PREVIEW ? "flexable-aipreview" : base.scheme,
    android: {
      ...base.android,
      package: AI_PREVIEW ? "com.flexable.app.aipreview" : base.android?.package,
      runtimeVersion: AI_PREVIEW ? "3.1.0-ai-preview" : "3.1.0.34",
    },
    plugins: (base.plugins ?? []).map((p) =>
      Array.isArray(p) && p[0] === "react-native-google-mobile-ads" ? [p[0], { ...p[1], androidAppId: TEST_ADMOB_APP_ID }] : p,
    ),
    extra: { ...base.extra, appVariant: AI_PREVIEW ? "ai-preview" : "ai-internal" },
  };
};
