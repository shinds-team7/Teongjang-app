import type { BackupNative } from "./backupNativeTypes";

// iOS and the web have no native backup module: the JavaScript fallbacks in src/local/backup.ts run.
export const backupNative: BackupNative | null = null;
