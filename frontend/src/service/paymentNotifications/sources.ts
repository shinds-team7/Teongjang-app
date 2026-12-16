import type { PaymentNotice } from "./native";
import { parseShinhanNotice, type PaymentParse } from "./parse";
import { CARD_BRAND_NAMES, parseCardNotice, parsePaymentMessage, type CardBrand } from "./cards";

export function isPaymentMessage(notice: PaymentNotice) {
  return notice.packageName === "com.google.android.apps.messaging" ||
    notice.packageName === "com.samsung.android.messaging";
}

export const SHINHAN_PACKAGE = "com.shcard.smartpay";
export const WALLETS: Record<string, string> = {
  "viva.republica.toss": "토스",
  "com.kakaobank.channel": "카카오뱅크",
  "com.kakaopay.app": "카카오페이",
  "com.kbstar.kbbank": "KB스타뱅킹",
  "com.shinhan.sbanking": "신한 SOL",
  "com.hanabank.oqf": "하나원큐",
  "com.wooribank.smart.npib": "우리WON뱅킹",
  "nh.smart.banking": "NH스마트뱅킹",
  "com.ibk.android.ionebank": "i-ONE Bank",
  "com.kbankwith.smartbank": "케이뱅크",
  "com.scbank.ma30": "SC제일은행",
  "kr.co.dgb.dgbm": "iM뱅크",
  "kr.co.busanbank.mbp": "BNK부산은행",
  "com.hanaskcard.paycla": "하나Pay",
  "com.wooricard.smartapp": "우리WON카드",
  "kvp.jjy.MispAndroid320": "페이북",
};

export const isWallet = (n: PaymentNotice) =>
  Object.prototype.hasOwnProperty.call(WALLETS, n.packageName ?? "");

function parseWallet(n: PaymentNotice): PaymentParse {
  const text = [n.title, n.body].join("\n").trim();
  const reject = { reason: "결제처와 금액을 직접 확인해 주세요" };
  if (!/결제|승인/.test(text) ||
      /이체|송금|인증|광고|입금|출금|대금|취소|환불|해외|실패|충전|거절|요청|예정|잔액|적립|누적|https?:/i.test(text)) return reject;
  const amounts = [...text.matchAll(/(?:^|[\s:：])(\d{1,3}(?:,\d{3})+|\d+)\s*원/g)];
  if (amounts.length !== 1) return reject;
  const amount = Number(amounts[0][1].replace(/,/g, ""));
  const title = text.match(/(?:^|\n)(?:가맹점명?|결제처|이용처|사용처|상호명?)\s*[:：]\s*([^\n]+)/)?.[1]?.trim()
    ?? text.match(/(?:^|\n)([^\n]{2,30})에서\s+[\d,]+\s*원\s*결제/)?.[1]?.trim()
    ?? text.match(/(?:^|\n)([^\n]{2,30}?)\s+[\d,]+\s*원\s*(?:결제|승인)(?:\s*완료)?(?:\n|$)/)?.[1]?.trim()
    ?? text.match(/(?:결제|승인)\s*[:：]?\s*[\d,]+\s*원\s*\n([^\n]{2,30})$/)?.[1]?.trim();
  if (!title || title.length > 40 || /\d{4}|님|[*@]|결제|승인/.test(title) ||
      !amount || amount > 999999999999 || !Number.isFinite(n.postedAt)) return reject;
  const occurredAt = new Date(n.postedAt + 9 * 3600000).toISOString().slice(0, 16) + ":00+09:00";
  return { approval: { title, amount, occurredAt } };
}

/**
 * 자동 기록하는 카드 앱 패키지와 그 카드사. 여기에 더하면 네이티브 리스너도 그 앱 알림을 모으기 시작한다(setSources).
 * 신한 외 패키지 이름은 Play 스토어 앱 이름으로 넣은 것이고 2026-11-14 기준 실기기로 확인하지 않았다.
 * 개발자용 알림 원문 확인에 다른 패키지가 보이면 여기를 고친다(결정 2026-11-14 8·9).
 * 은행·간편결제는 별도 동의한 경우에만 확인 목록으로 보낸다.
 */
export const CARD_PACKAGES: Record<string, CardBrand> = {
  "kr.co.samsungcard.mpocket": "SAMSUNG", // 삼성카드
  "com.hyundaicard.appcard": "HYUNDAI", // 현대카드
  "com.kbcard.cxh.appcard": "KB", // KB Pay
  "com.lcacApp": "LOTTE", // 롯데카드(디지로카)
  "nh.smart.nhallonepay": "NH", // NH pay(2025-03 NH농협카드 앱을 통합)
};

/** 제목이나 본문 맨 앞에 (광고) 또는 [광고] 표시가 있는지 확인한다. */
export function isAdNotice(notice: Pick<PaymentNotice, "title" | "body">) {
  return [notice.title, notice.body].some((text) =>
    /^\s*(?:\(\s*광고\s*\)|\[\s*광고\s*\])/.test(text ?? ""),
  );
}

export function parsePaymentNotice(notice: PaymentNotice): PaymentParse {
  if (isWallet(notice)) return parseWallet(notice);
  if (isPaymentMessage(notice)) return parsePaymentMessage(notice.body, notice.postedAt);
  const name = notice.packageName || SHINHAN_PACKAGE;
  if (name === SHINHAN_PACKAGE) return parseShinhanNotice(notice);
  const brand = CARD_PACKAGES[name];
  return brand
    ? parseCardNotice(brand, notice)
    : { reason: "지원하지 않는 카드 앱 알림이에요" };
}

export function extraPaymentSources(): string[] {
  return Object.keys(CARD_PACKAGES);
}

/** 자동 기록 메모에 적는 카드사 이름 */
export function paymentSourceName(notice: PaymentNotice): string {
  if (isWallet(notice)) return WALLETS[notice.packageName!];
  if (isPaymentMessage(notice)) return "문자";
  const brand = CARD_PACKAGES[notice.packageName || SHINHAN_PACKAGE];
  return brand ? CARD_BRAND_NAMES[brand] : "신한카드";
}
