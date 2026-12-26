// Coin and costume operations (docs/coin-plan.md). Each call is one ledger request: it is saved whole or undone.
// Paths are only used for web fixtures and error reporting.
import { runLedger } from "@/local";
import { Query } from "@/local/query";
import { runOperation } from "./api/client";

const POST = "POST";

export const checkIn = () =>
  runOperation("/coins/check-in", { method: POST }, () => runLedger((ledger) => ledger.checkIn()));
export const ackRewards = (ids: number[]) =>
  runOperation("/coins/rewards/ack", { method: POST, body: { ids } }, () => runLedger((ledger) => ledger.ack({ ids })));
export const getWallet = () => runOperation("/coins", {}, () => runLedger((ledger) => ledger.walletResponse()));
/** 광고를 끝까지 본 뒤 기본 보상(하루 3번, 같은 requestId는 한 번만). 한도를 넘으면 rewarded false */
export const grantAdReward = (requestId: string) =>
  runOperation("/coins/ad-reward", { method: POST, body: { requestId } }, () =>
    runLedger((ledger) => ledger.rewardAd({ requestId })),
  );
/** 기본 보상을 받은 같은 requestId로 시청 시간 보너스. 기본 보상이 없으면 AD_NOT_REWARDED */
export const claimAdBonus = (requestId: string, watchedSeconds: number) =>
  runOperation("/coins/ad-bonus", { method: POST, body: { requestId, watchedSeconds } }, () =>
    runLedger((ledger) => ledger.adBonus({ requestId, watchedSeconds })),
  );
export const collectCoins = () =>
  runOperation("/coins/collect", { method: POST }, () => runLedger((ledger) => ledger.collect()));
export const getAttendance = () =>
  runOperation("/coins/attendance", {}, () => runLedger((ledger) => ledger.attendance()));
/** Pays today's attendance once; calling again returns rewarded 0. */
export const attend = () =>
  runOperation("/coins/attendance", { method: POST }, () => runLedger((ledger) => ledger.attend()));
/** Newest first. Pass the previous page's nextBefore to read older entries. */
export const getLedger = (before?: number) => {
  const query = before === undefined ? "" : `before=${before}`;
  return runOperation("/coins/ledger" + (query && "?" + query), {}, () =>
    runLedger((ledger) => ledger.coinLedger(new Query(query))),
  );
};

export const getOutfits = () => runOperation("/outfits", {}, () => runLedger((ledger) => ledger.outfits()));
export const purchaseOutfit = (id: string) =>
  runOperation(`/outfits/${encodeURIComponent(id)}/purchase`, { method: POST }, () =>
    runLedger((ledger) => ledger.purchase(id)),
  );
export const equipOutfit = (outfitId: string | null) =>
  runOperation("/outfits/equipped", { method: "PUT", body: { outfitId } }, () =>
    runLedger((ledger) => ledger.equip({ outfitId })),
  );
