import { requireOptionalNativeModule } from "expo-modules-core";
import type { BackupNative } from "./backupNativeTypes";

export const backupNative = requireOptionalNativeModule<BackupNative>("BackupFile");
