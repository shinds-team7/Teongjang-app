package com.flexable.api.statement;

/** 지원하는 은행 형식인데 내용을 믿고 저장할 수 없을 때. 메시지는 개발용이고 거래 내용은 넣지 않는다. */
public class UnreadableStatementException extends RuntimeException {

	public UnreadableStatementException(String reason) {
		super(reason);
	}

	/** 읽지 못한 줄의 모양만 덧붙인다(글자·숫자를 가린 {@link #shape}). 원문은 넣지 않는다. */
	public UnreadableStatementException(String reason, String line) {
		super(reason + " 모양=[" + shape(line) + "]");
	}

	/**
	 * 운영 로그로 형식 문제를 고칠 수 있게 줄의 모양만 남긴다. 한글은 가, 영문은 a, 숫자는 9로 바꾸고
	 * 띄어쓰기·기호·자릿수는 그대로 둔다. 이름·가맹점·금액은 알아볼 수 없다. 120자에서 자른다.
	 */
	static String shape(String line) {
		StringBuilder b = new StringBuilder();
		for (int i = 0; i < line.length() && b.length() < 120; i++) {
			char c = line.charAt(i);
			if (c >= '가' && c <= '힣') {
				b.append('가');
			}
			else if (Character.isLetter(c)) {
				b.append('a');
			}
			else if (Character.isDigit(c)) {
				b.append('9');
			}
			else {
				b.append(c);
			}
		}
		return b.toString();
	}
}
