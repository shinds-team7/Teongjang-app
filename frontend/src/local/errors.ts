// Errors from the on-device ledger, with the codes and messages the server used (common.ErrorCode).
export const MESSAGES = {
  VALIDATION_FAILED: "입력한 내용을 확인해 주세요",
  NOT_FOUND: "찾을 수 없어요",
  BUDGET_NOT_SET: "초기 예산을 먼저 설정해 주세요",
  BUDGET_INCOME_CHANGED: "수입 설정이 바뀌었어요. 다시 요청하고 확인해 주세요",
  CATEGORY_DUPLICATE: "같은 이름의 카테고리가 이미 있어요",
  SEED_NOT_PENDING: "이미 반영했거나 반영할 수 있는 기간이 지났어요",
  OUTFIT_NOT_FOR_SALE: "코인으로 살 수 없는 코스튬이에요",
  OUTFIT_OWNED: "이미 가진 코스튬이에요",
  OUTFIT_LOCKED: "아직 열리지 않은 코스튬이에요",
  COINS_NOT_ENOUGH: "코인이 모자라요",
  AD_NOT_REWARDED: "광고 보상을 아직 확인하지 못했어요. 잠시 후 다시 확인해 주세요",
  UPDATING: "업데이트 중이에요. 다음 버전에서 다시 쓸 수 있어요",
  INTERNAL_ERROR: "일시적인 오류가 발생했어요. 잠시 후 다시 시도해 주세요",
} as const;
export type LocalCode = keyof typeof MESSAGES;

export class LocalError extends Error {
  constructor(
    readonly code: LocalCode,
    message: string = MESSAGES[code],
    readonly fields: Record<string, string> = {},
  ) {
    super(message);
  }
}

export function invalid(field: string, message: string): never {
  throw new LocalError("VALIDATION_FAILED", message, { [field]: message });
}

export function fail(code: LocalCode): never {
  throw new LocalError(code);
}
