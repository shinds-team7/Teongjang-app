import { getAttendance, getLedger, getWallet } from "./coinApi";
import { useLoadedResource } from "./ui";

// Stable functions: a new one on every render would load again.
const firstLedgerPage = () => getLedger();

export const useCoinLedger = () => useLoadedResource("coinLedger", firstLedgerPage);
export const useCoinWallet = () => useLoadedResource("coinWallet", getWallet);
export const useAttendance = (enabled: boolean) =>
  useLoadedResource(enabled ? "attendance" : null, getAttendance);
