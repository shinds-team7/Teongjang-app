package com.flexable.api.budget;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.LocalDate;
import java.time.ZoneId;

import org.junit.jupiter.api.Test;

/** 기록할 수입일 계산(policies §11). API 흐름은 IncomePolicyTest. */
class IncomePosterTest {

	private static final ZoneId SEOUL = ZoneId.of("Asia/Seoul");

	private static BudgetSettings settings(String balanceDay, int payday, String postedOn) {
		BudgetSettings s = new BudgetSettings(1L);
		s.apply(300_000, LocalDate.parse(balanceDay).atTime(12, 0).atZone(SEOUL).toInstant(), payday, 2_500_000, 0,
				LocalDate.parse(balanceDay).atStartOfDay(SEOUL).toInstant());
		if (postedOn != null) {
			s.markIncomePosted(LocalDate.parse(postedOn));
		}
		return s;
	}

	@Test
	void 전달_수입일이_주말로_이번_달에_밀려도_기록한다() {
		// 1-31(토) 수입일은 2-2(월)로 밀린다. 잔액 기준일이 2-1이어도 2-2는 그 뒤라 기록 대상이다.
		BudgetSettings s = settings("2026-02-01", 31, "2025-12-31");
		assertThat(IncomePoster.due(s, LocalDate.parse("2026-02-02"), SEOUL)).containsExactly(LocalDate.parse("2026-02-02"));
	}

	@Test
	void 처리한_수입일_다음부터_오늘까지_모두() {
		BudgetSettings s = settings("2026-11-20", 1, "2026-12-01");
		assertThat(IncomePoster.due(s, LocalDate.parse("2027-02-03"), SEOUL))
			.containsExactly(LocalDate.parse("2027-01-04"), LocalDate.parse("2027-02-01"));
	}
}
