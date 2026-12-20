// Only the separate package may insert sample records. Both AI test builds use test ads.
import Constants from "expo-constants";

const variant = Constants.expoConfig?.extra?.appVariant;
export const AI_PREVIEW = variant === "ai-preview";
export const AI_TEST_BUILD = AI_PREVIEW || variant === "ai-internal";
export const AI_TEST_ADS = AI_TEST_BUILD;
