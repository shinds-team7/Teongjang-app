// Only the separate package may insert sample records. Both AI test builds use test ads.
import Constants from "expo-constants";
import * as Updates from "expo-updates";

const variant = Constants.expoConfig?.extra?.appVariant;
export const AI_PREVIEW = variant === "ai-preview";
export const AI_TEST_BUILD = AI_PREVIEW || variant === "ai-internal";
export const AI_TEST_ADS = AI_TEST_BUILD;

// Show the running bundle, never the most recently downloaded (pending) update.
const runtime = Updates.runtimeVersion ?? "테스트";
const build = /^3\.1\.0\.(\d+)$/.exec(runtime)?.[1];
const running = Updates.isEmbeddedLaunch ? "기본 내장본" : Updates.updateId ? "OTA " + Updates.updateId.slice(0, 8) : "로컬";
export const AI_TEST_VERSION = AI_TEST_BUILD ? [build ? "빌드 " + build : runtime, running].join(" · ") : "";
