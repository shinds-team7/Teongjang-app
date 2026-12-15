package com.flexable.api.common;

import org.springframework.http.HttpStatus;

public enum ErrorCode {
	VALIDATION_FAILED(HttpStatus.BAD_REQUEST, "입력한 내용을 확인해 주세요"),
	UNAUTHORIZED(HttpStatus.UNAUTHORIZED, "다시 로그인해 주세요"),
	INVALID_CREDENTIALS(HttpStatus.UNAUTHORIZED, "이메일 또는 비밀번호가 맞지 않아요"),
	SOCIAL_ACCOUNT(HttpStatus.UNAUTHORIZED, "카카오·Google로 가입한 계정이에요. 가입한 방법으로 로그인해 주세요"),
	OAUTH_CODE_INVALID(HttpStatus.UNAUTHORIZED, "로그인 시간이 지났어요. 다시 시도해 주세요"),
	NOT_FOUND(HttpStatus.NOT_FOUND, "찾을 수 없어요"),
	BUDGET_NOT_SET(HttpStatus.NOT_FOUND, "초기 예산을 먼저 설정해 주세요"),
	BUDGET_INCOME_CHANGED(HttpStatus.CONFLICT, "수입 설정이 바뀌었어요. 다시 요청하고 확인해 주세요"),
	EMAIL_UNAVAILABLE(HttpStatus.CONFLICT, "이 이메일로 가입할 수 없어요. 로그인하거나 비밀번호를 찾아보세요"),
	CATEGORY_DUPLICATE(HttpStatus.CONFLICT, "같은 이름의 카테고리가 이미 있어요"),
	CATEGORY_DEFAULT(HttpStatus.CONFLICT, "기본 카테고리는 삭제할 수 없어요"),
	SEED_NOT_PENDING(HttpStatus.CONFLICT, "이미 반영했거나 반영할 수 있는 기간이 지났어요"),
	OUTFIT_NOT_FOR_SALE(HttpStatus.CONFLICT, "코인으로 살 수 없는 코스튬이에요"),
	OUTFIT_OWNED(HttpStatus.CONFLICT, "이미 가진 코스튬이에요"),
	OUTFIT_LOCKED(HttpStatus.CONFLICT, "아직 열리지 않은 코스튬이에요"),
	COINS_NOT_ENOUGH(HttpStatus.CONFLICT, "코인이 모자라요"),
	REFERRAL_CODE_INVALID(HttpStatus.BAD_REQUEST, "추천 코드를 확인해 주세요. 내 코드는 등록할 수 없어요"),
	REFERRAL_ALREADY(HttpStatus.CONFLICT, "추천 코드는 한 번만 등록할 수 있어요"),
	LINK_CODE_INVALID(HttpStatus.BAD_REQUEST, "연동 코드가 맞지 않거나 시간이 지났어요. 앱에서 새 코드를 받아 주세요"),
	LINK_NOT_FOUND(HttpStatus.NOT_FOUND, "앱 연동이 해제됐어요"),
	WEB_LINK_RETIRED(HttpStatus.GONE, "웹사이트 연동이 종료됐어요. 가계부 기록은 앱에서 확인해 주세요"),
	TOO_MANY_ATTEMPTS(HttpStatus.TOO_MANY_REQUESTS, "잠시 후 다시 시도해 주세요"),
	AD_NOT_REWARDED(HttpStatus.CONFLICT, "광고 보상을 아직 확인하지 못했어요. 잠시 후 다시 확인해 주세요"),
	CHAT_UNAVAILABLE(HttpStatus.SERVICE_UNAVAILABLE, "지금은 AI 메이트를 쓸 수 없어요"),
	CHAT_FAILED(HttpStatus.BAD_GATEWAY, "AI 메이트가 답하지 못했어요. 잠시 후 다시 시도해 주세요"),
	STATEMENT_PASSWORD(HttpStatus.BAD_REQUEST, "PDF 비밀번호가 맞지 않아요"),
	STATEMENT_UNSUPPORTED(HttpStatus.BAD_REQUEST, "읽을 수 없는 거래내역서예요. 신한은행 거래내역조회 PDF를 올려 주세요"),
	INTERNAL_ERROR(HttpStatus.INTERNAL_SERVER_ERROR, "일시적인 오류가 발생했어요. 잠시 후 다시 시도해 주세요");

	private final HttpStatus status;
	private final String message;

	ErrorCode(HttpStatus status, String message) {
		this.status = status;
		this.message = message;
	}

	public HttpStatus status() {
		return status;
	}

	public String message() {
		return message;
	}
}
