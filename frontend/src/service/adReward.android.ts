// 보상형 광고(Android 앱). 광고를 끝까지 보면(EARNED_REWARD) 기기 원장이 기본 10코인을 적립하고,
// 광고가 열려 있던 시간(초)으로 보너스를 더한다(15~30초 +5, 30초 이상 +10, docs/coin-plan.md "광고 보상").
// 3.0부터 서버가 없어 구글 검증 콜백(SSV)은 쓰지 않으므로 사용자 식별값을 광고 요청에 싣지 않는다.
import mobileAds, {
  AdEventType,
  RewardedAd,
  RewardedAdEventType,
  TestIds,
} from "react-native-google-mobile-ads";
import { AI_TEST_ADS } from "./variant";

export const adsSupported = true;
export type AdResult = "earned" | "closed" | "failed";
/** seconds: 광고가 열린 뒤 닫힐 때까지 초(열리지 않았으면 0) */
export type AdOutcome = { result: AdResult; seconds: number };

// 개발 중(__DEV__)과 AI 메이트 테스트 앱(ai-preview)에서는 구글 테스트 광고만 쓴다. 실제 광고를 개발 중에 반복해서 보면 AdMob이 무효 트래픽으로 제재할 수 있다.
// 배포 빌드는 "광고 시청 코인 획득" 광고 단위(AdMob 콘솔). 광고 단위 ID는 앱에 그대로 들어가는 공개 값이다.
const REWARDED_UNIT = "ca-app-pub-3401841469269585/7434171761";
const UNIT = __DEV__ || AI_TEST_ADS ? TestIds.REWARDED : REWARDED_UNIT;

let started: Promise<unknown> | null = null;

export async function showRewardedAd(): Promise<AdOutcome> {
  started ??= mobileAds().initialize();
  try {
    await started;
  } catch {
    // 오프라인 등으로 실패했으면 다음에 누를 때 다시 초기화한다(앱을 다시 켜지 않아도)
    started = null;
    return { result: "failed", seconds: 0 };
  }
  return new Promise<AdOutcome>((resolve) => {
    const ad = RewardedAd.createForAdRequest(UNIT, {
      // 개인정보처리방침 11장: 맞춤형 광고에는 쓰지 않도록 요청한다
      requestNonPersonalizedAdsOnly: true,
    });
    let earned = false;
    let openedAt = 0;
    const off: (() => void)[] = [];
    const done = (r: AdResult) => {
      off.forEach((f) => f());
      const seconds = openedAt ? Math.round((Date.now() - openedAt) / 1000) : 0;
      resolve({ result: r, seconds: Math.min(3600, Math.max(0, seconds)) });
    };
    off.push(
      ad.addAdEventListener(RewardedAdEventType.LOADED, () => {
        ad.show().catch(() => done("failed"));
      }),
      ad.addAdEventListener(AdEventType.OPENED, () => {
        openedAt = Date.now();
      }),
      ad.addAdEventListener(RewardedAdEventType.EARNED_REWARD, () => {
        earned = true;
      }),
      ad.addAdEventListener(AdEventType.CLOSED, () =>
        done(earned ? "earned" : "closed"),
      ),
      ad.addAdEventListener(AdEventType.ERROR, () => done("failed")),
    );
    ad.load();
  });
}
