// Which build this is. "ai-preview" = the AI 메이트 test app (app.config.ts, EAS profile ai-preview):
// separate package and ledger, test ads only. Every other build is the normal app.
import Constants from "expo-constants";

export const AI_PREVIEW = Constants.expoConfig?.extra?.appVariant === "ai-preview";
