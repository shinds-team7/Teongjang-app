import { requireOptionalNativeModule } from "expo-modules-core";
import { Platform } from "react-native";

export const native = Platform.OS === "android"
  ? requireOptionalNativeModule<{ widget?(date: string, amount: number): Promise<void> }>("BudgetNotification")
  : null;

export async function hideWidget() {
  await native?.widget?.("", 0).catch(() => {});
}
