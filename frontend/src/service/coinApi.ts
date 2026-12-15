// Coin and costume endpoints (docs/API.md "코인·코스튬"). Screens call these instead of api() directly.
import { api } from "./api/client";
import type {
  AdBonus,
  Attendance,
  AttendResult,
  CheckIn,
  CoinLedgerPage,
  CoinWallet,
  CollectResult,
  OutfitList,
} from "./types";

export const checkIn = () => api<CheckIn>("/coins/check-in", { method: "POST" });
export const ackRewards = (ids: number[]) =>
  api<void>("/coins/rewards/ack", { method: "POST", body: { ids } });
export const getWallet = () => api<CoinWallet>("/coins");
/** 광고를 끝까지 본 뒤 기본 보상(하루 3번, 같은 requestId는 한 번만). 한도를 넘으면 rewarded false */
export const grantAdReward = (requestId: string) =>
  api<{ rewarded: boolean; wallet: CoinWallet }>("/coins/ad-reward", { method: "POST", body: { requestId } });
/** 기본 보상을 받은 같은 requestId로 시청 시간 보너스. 기본 보상이 없으면 AD_NOT_REWARDED */
export const claimAdBonus = (requestId: string, watchedSeconds: number) =>
  api<AdBonus>("/coins/ad-bonus", {
    method: "POST",
    body: { requestId, watchedSeconds },
  });
export const collectCoins = () => api<CollectResult>("/coins/collect", { method: "POST" });
export const getAttendance = () => api<Attendance>("/coins/attendance");
/** Pays today's attendance once; calling again returns rewarded 0. */
export const attend = () => api<AttendResult>("/coins/attendance", { method: "POST" });
/** Newest first. Pass the previous page's nextBefore to read older entries. */
export const getLedger = (before?: number) =>
  api<CoinLedgerPage>(before == null ? "/coins/ledger" : `/coins/ledger?before=${before}`);

export const getOutfits = () => api<OutfitList>("/outfits");
export const purchaseOutfit = (id: string) =>
  api<OutfitList>(`/outfits/${encodeURIComponent(id)}/purchase`, { method: "POST" });
export const equipOutfit = (outfitId: string | null) =>
  api<OutfitList>("/outfits/equipped", { method: "PUT", body: { outfitId } });
