package com.flexable.api.budget;

import static org.hamcrest.Matchers.nullValue;
import static org.hamcrest.Matchers.hasSize;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import com.jayway.jsonpath.JsonPath;

/**
 * 시드머니: 모아둔 돈 + 수입일 전날부터 반영하는 주기별 금액. 날짜가 중요해서 시계를 고정한다.
 * 2026년 10월 26일(월)이 수입일이면 반영일(주기 마지막 날)은 10월 25일이다.
 */
@SpringBootTest
@AutoConfigureMockMvc
class SeedMoneyFlowTest {


	static class MutableClock extends Clock {
		volatile Instant now = Instant.parse("2026-10-01T03:00:00Z");

		@Override
		public ZoneId getZone() {
			return ZoneOffset.UTC;
		}

		@Override
		public Clock withZone(ZoneId zone) {
			return Clock.fixed(now, zone);
		}

		@Override
		public Instant instant() {
			return now;
		}

		/** 서울 날짜 정오로 옮긴다. */
		void seoulNoon(String date) {
			now = Instant.parse(date + "T03:00:00Z");
		}
	}

	@TestConfiguration
	static class ClockConfig {
		@Bean
		@Primary
		MutableClock testClock() {
			return new MutableClock();
		}
	}

	@Autowired
	MockMvc mvc;

	@Autowired
	MutableClock clock;

	@Autowired
	SeedMoneyEntryRepository seedEntries;

	private MockHttpServletRequestBuilder auth(MockHttpServletRequestBuilder b, String token, String body) {
		b.header("Authorization", "Bearer " + token);
		return body == null ? b : b.contentType(MediaType.APPLICATION_JSON).content(body);
	}

	private String read(ResultActions r, String path) throws Exception {
		return String.valueOf((Object) JsonPath.read(r.andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8), path));
	}

	/** 토큰 만료는 실제 시각으로 검사하므로, 가입(토큰 발급)만 지금 시각에 하고 고정한 시각으로 돌아온다. */
	private String signup() throws Exception {
		Instant fixed = clock.now;
		clock.now = Instant.now();
		try {
			ResultActions r = mvc.perform(post("/api/v1/auth/signup").contentType(MediaType.APPLICATION_JSON)
				.content("{\"email\":\"seed-" + UUID.randomUUID()
						+ "@example.com\",\"password\":\"abcd1234\",\"agreeTerms\":true,\"agreePrivacy\":true}"))
				.andExpect(status().isCreated());
			return read(r, "$.accessToken");
		}
		finally {
			clock.now = fixed;
		}
	}

	private static final String SETTINGS = "{\"balance\":1000000,\"payday\":26,\"incomeAmount\":0,"
			+ "\"cardUnpaid\":50000,\"fixedExpenses\":[],\"protectedItems\":[{\"name\":\"적금\",\"amount\":300000}]";

	@Test
	void correctTotalPreservesLivingBudgetAndHistoryIncludingZeroAndFutureTransfers() throws Exception {
		clock.seoulNoon("2026-10-01");
		String token = signup();
		mvc.perform(auth(put("/api/v1/budget/settings"), token, SETTINGS + ",\"seedBase\":500000}"))
			.andExpect(status().isOk());
		clock.now = clock.now.plusSeconds(1);
		mvc.perform(auth(post("/api/v1/budget/seed-money/transfers"), token, "{\"amount\":100000}"))
			.andExpect(status().isCreated()).andExpect(jsonPath("$.total").value(600000));
		String estimated = read(mvc.perform(auth(get("/api/v1/budget/today"), token, null)), "$.estimatedBalance");
		String daily = read(mvc.perform(auth(get("/api/v1/budget/today"), token, null)), "$.dailyBudget");
		clock.now = clock.now.plusSeconds(1);
		mvc.perform(auth(put("/api/v1/budget/seed-money/total"), token, "{\"total\":10000}"))
			.andExpect(status().isOk()).andExpect(jsonPath("$.total").value(10000))
			.andExpect(jsonPath("$.entries[0].choice").value("ADJUSTMENT"))
			.andExpect(jsonPath("$.entries[0].amount").value(-590000))
			.andExpect(jsonPath("$.entries[1].choice").value("EXTRA"));
		mvc.perform(auth(get("/api/v1/budget/today"), token, null))
			.andExpect(jsonPath("$.estimatedBalance").value(Long.parseLong(estimated)))
			.andExpect(jsonPath("$.dailyBudget").value(Long.parseLong(daily)));
		// 같은 총액을 다시 저장해도 차액을 중복 반영하지 않는다.
		mvc.perform(auth(put("/api/v1/budget/seed-money/total"), token, "{\"total\":10000}"))
			.andExpect(jsonPath("$.entries", hasSize(2)));
		clock.now = clock.now.plusSeconds(1);
		mvc.perform(auth(put("/api/v1/budget/seed-money/total"), token, "{\"total\":200000}"))
			.andExpect(jsonPath("$.total").value(200000));
		clock.now = clock.now.plusSeconds(1);
		mvc.perform(auth(put("/api/v1/budget/seed-money/total"), token, "{\"total\":0}"))
			.andExpect(jsonPath("$.total").value(0));
		mvc.perform(auth(put("/api/v1/budget/seed-money/base"), token, "{\"base\":0}"))
			.andExpect(status().isBadRequest());
		mvc.perform(auth(put("/api/v1/budget/settings"), token, SETTINGS + ",\"seedBase\":0}"))
			.andExpect(status().isBadRequest());
		clock.now = clock.now.plusSeconds(1);
		mvc.perform(auth(post("/api/v1/budget/seed-money/transfers"), token, "{\"amount\":1000}"))
			.andExpect(status().isCreated()).andExpect(jsonPath("$.total").value(1000));
		mvc.perform(auth(get("/api/v1/budget/today"), token, null))
			.andExpect(jsonPath("$.estimatedBalance").value(Long.parseLong(estimated) - 1000));
		String other = signup();
		mvc.perform(auth(put("/api/v1/budget/seed-money/total"), other, "{\"total\":1000}"))
			.andExpect(status().isNotFound());
		mvc.perform(auth(get("/api/v1/budget/seed-money"), token, null)).andExpect(jsonPath("$.total").value(1000));
	}

	@Test
	void simultaneousTotalCorrectionsDoNotDuplicateTheDifference() throws Exception {
		clock.seoulNoon("2026-10-01");
		String token = signup();
		mvc.perform(auth(put("/api/v1/budget/settings"), token, SETTINGS + ",\"seedBase\":500000}"))
			.andExpect(status().isOk());
		var start = new java.util.concurrent.CountDownLatch(1);
		try (var workers = java.util.concurrent.Executors.newFixedThreadPool(2)) {
			java.util.concurrent.Callable<Void> correct = () -> {
				start.await();
				mvc.perform(auth(put("/api/v1/budget/seed-money/total"), token, "{\"total\":0}"))
					.andExpect(status().isOk());
				return null;
			};
			var first = workers.submit(correct);
			var second = workers.submit(correct);
			start.countDown();
			first.get(20, java.util.concurrent.TimeUnit.SECONDS);
			second.get(20, java.util.concurrent.TimeUnit.SECONDS);
		}
		mvc.perform(auth(get("/api/v1/budget/seed-money"), token, null))
			.andExpect(jsonPath("$.total").value(0)).andExpect(jsonPath("$.entries", hasSize(1)));
	}

	@Test
	void confirmOncePerCycleAndWaitUntilNextCycle() throws Exception {
		clock.seoulNoon("2026-10-01");
		String token = signup();
		mvc.perform(auth(put("/api/v1/budget/settings"), token, SETTINGS + ",\"seedBase\":500000}"))
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.seedBase").value(500000));
		mvc.perform(auth(get("/api/v1/budget/today"), token, null)).andExpect(status().isOk());

		// 이전 앱(seedBase 없음)이 설정을 다시 저장해도 모아둔 돈은 그대로다.
		mvc.perform(auth(put("/api/v1/budget/settings"), token, SETTINGS + "}"))
			.andExpect(jsonPath("$.seedBase").value(500000));

		// 앱을 쓰기 시작한 뒤 끝난 주기가 없으면 반영할 것이 없다.
		mvc.perform(auth(get("/api/v1/budget/seed-money"), token, null))
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.base").value(500000))
			.andExpect(jsonPath("$.total").value(500000))
			.andExpect(jsonPath("$.monthlyGoal").value(300000))
			.andExpect(jsonPath("$.pending").value(nullValue()));

		// 수입일 전날: 매달 저축할 돈 30만, 남은 돈 전부 = 잔액 100만 − 카드 미결제 5만.
		clock.seoulNoon("2026-10-25");
		mvc.perform(auth(get("/api/v1/budget/seed-money"), token, null))
			.andExpect(jsonPath("$.pending.cycleEnd").value("2026-10-25"))
			.andExpect(jsonPath("$.pending.payday").value("2026-10-26"))
			.andExpect(jsonPath("$.pending.goalAmount").value(300000))
			.andExpect(jsonPath("$.pending.allAmount").value(950000));

		// 응답하지 않으면 다음 주기 중에도 기다린다.
		clock.seoulNoon("2026-10-28");
		mvc.perform(auth(get("/api/v1/budget/seed-money"), token, null))
			.andExpect(jsonPath("$.pending.cycleEnd").value("2026-10-25"));
		mvc.perform(auth(post("/api/v1/budget/seed-money/entries"), token,
				"{\"cycleEnd\":\"2026-10-25\",\"choice\":\"ALL\"}"))
			.andExpect(status().isCreated())
			.andExpect(jsonPath("$.total").value(1450000))
			.andExpect(jsonPath("$.saved").value(950000))
			.andExpect(jsonPath("$.pending").value(nullValue()))
			.andExpect(jsonPath("$.entries[0].choice").value("ALL"));
		// 옮긴 돈은 통장 잔액에서 빠진다.
		mvc.perform(auth(get("/api/v1/budget/today"), token, null))
			.andExpect(jsonPath("$.estimatedBalance").value(50000));
		mvc.perform(auth(post("/api/v1/budget/seed-money/entries"), token,
				"{\"cycleEnd\":\"2026-10-25\",\"choice\":\"GOAL\"}"))
			.andExpect(status().isConflict())
			.andExpect(jsonPath("$.code").value("SEED_NOT_PENDING"));

		// 다음 수입일(11/26 목) 전날. 직접 입력은 금액이 필요하고 0원도 된다.
		clock.seoulNoon("2026-11-25");
		mvc.perform(auth(post("/api/v1/budget/seed-money/entries"), token,
				"{\"cycleEnd\":\"2026-11-25\",\"choice\":\"MANUAL\"}"))
			.andExpect(status().isBadRequest());
		mvc.perform(auth(post("/api/v1/budget/seed-money/entries"), token,
				"{\"cycleEnd\":\"2026-11-25\",\"choice\":\"MANUAL\",\"amount\":0}"))
			.andExpect(status().isCreated())
			.andExpect(jsonPath("$.total").value(1450000));
	}

	@Test
	void transferAnytimeUpToMovableAndEditSeedBase() throws Exception {
		clock.seoulNoon("2026-10-01");
		String token = signup();
		mvc.perform(auth(put("/api/v1/budget/settings"), token, SETTINGS + ",\"seedBase\":500000}"))
			.andExpect(status().isOk());
		mvc.perform(auth(get("/api/v1/budget/today"), token, null)).andExpect(status().isOk());
		// 설정을 저장한 뒤의 시각에 옮겨야 잔액에서 빠진 돈으로 센다.
		clock.seoulNoon("2026-10-02");
		long movable = Long.parseLong(read(mvc.perform(auth(get("/api/v1/budget/seed-money"), token, null)), "$.movable"));
		org.assertj.core.api.Assertions.assertThat(movable).isPositive();
		long balance = Long.parseLong(read(mvc.perform(auth(get("/api/v1/budget/today"), token, null)), "$.estimatedBalance"));

		// 수입일 전날이 아니어도, 여러 번, 남은 생활비까지 보낼 수 있다.
		mvc.perform(auth(post("/api/v1/budget/seed-money/transfers"), token, "{\"amount\":100000}"))
			.andExpect(status().isCreated())
			.andExpect(jsonPath("$.base").value(500000))
			.andExpect(jsonPath("$.saved").value(100000))
			.andExpect(jsonPath("$.total").value(600000))
			.andExpect(jsonPath("$.movable").value(movable - 100000))
			.andExpect(jsonPath("$.pending").value(nullValue()))
			.andExpect(jsonPath("$.entries[0].choice").value("EXTRA"))
			.andExpect(jsonPath("$.entries[0].cycleEnd").value("2026-10-02"))
			.andExpect(jsonPath("$.entries[0].amount").value(100000));
		mvc.perform(auth(post("/api/v1/budget/seed-money/transfers"), token, "{\"amount\":50000}"))
			.andExpect(status().isCreated())
			.andExpect(jsonPath("$.saved").value(150000))
			.andExpect(jsonPath("$.entries", hasSize(2)));
		// 옮긴 돈은 통장 잔액에서 빠진다.
		mvc.perform(auth(get("/api/v1/budget/today"), token, null))
			.andExpect(jsonPath("$.estimatedBalance").value(balance - 150000));

		// 남은 생활비보다 많거나 1원 미만은 받지 않는다.
		mvc.perform(auth(post("/api/v1/budget/seed-money/transfers"), token,
				"{\"amount\":" + (movable - 150000 + 1) + "}"))
			.andExpect(status().isBadRequest());
		mvc.perform(auth(post("/api/v1/budget/seed-money/transfers"), token, "{\"amount\":0}"))
			.andExpect(status().isBadRequest());

		// 모아둔 돈만 고친다. 옮긴 돈 기록과 잔액은 그대로다.
		mvc.perform(auth(put("/api/v1/budget/seed-money/base"), token, "{\"base\":200000}"))
			.andExpect(status().isOk())
			.andExpect(jsonPath("$.base").value(200000))
			.andExpect(jsonPath("$.saved").value(150000))
			.andExpect(jsonPath("$.total").value(350000))
			.andExpect(jsonPath("$.entries", hasSize(2)));
		mvc.perform(auth(put("/api/v1/budget/seed-money/base"), token, "{\"base\":-1}")).andExpect(status().isBadRequest());
		mvc.perform(auth(get("/api/v1/budget/today"), token, null))
			.andExpect(jsonPath("$.estimatedBalance").value(balance - 150000));

		// 반영 대기가 있어도 수입일 반영 요청의 방법으로 EXTRA는 쓸 수 없다.
		clock.seoulNoon("2026-10-25");
		mvc.perform(auth(post("/api/v1/budget/seed-money/entries"), token,
				"{\"cycleEnd\":\"2026-10-25\",\"choice\":\"EXTRA\"}"))
			.andExpect(status().isBadRequest());
	}

	@Test
	void movableExcludesScheduledExpenses() throws Exception {
		clock.seoulNoon("2026-10-01");
		String token = signup();
		mvc.perform(auth(put("/api/v1/budget/settings"), token, SETTINGS + ",\"seedBase\":0}")).andExpect(status().isOk());
		mvc.perform(auth(get("/api/v1/budget/today"), token, null)).andExpect(status().isOk());
		long before = Long.parseLong(read(mvc.perform(auth(get("/api/v1/budget/seed-money"), token, null)), "$.movable"));
		String categoryId = read(mvc.perform(auth(get("/api/v1/categories?type=EXPENSE"), token, null)), "$[0].id");

		// 예정 지출(내일·오늘)에 묶인 돈은 시드머니로 보낼 수 없다(policies §3 movable).
		mvc.perform(auth(post("/api/v1/scheduled-expenses"), token,
				"{\"amount\":30000,\"categoryId\":" + categoryId + ",\"title\":\"약속\",\"date\":\"2026-10-02\"}"))
			.andExpect(status().isCreated());
		clock.seoulNoon("2026-10-02");
		mvc.perform(auth(get("/api/v1/budget/seed-money"), token, null))
			.andExpect(jsonPath("$.movable").value(before - 30000));
		mvc.perform(auth(post("/api/v1/budget/seed-money/transfers"), token,
				"{\"amount\":" + (before - 30000 + 1) + "}"))
			.andExpect(status().isBadRequest());
	}

	@Test
	void unansweredCycleIsSkippedAtNextCycleEnd() throws Exception {
		clock.seoulNoon("2026-10-01");
		String token = signup();
		mvc.perform(auth(put("/api/v1/budget/settings"), token, SETTINGS + ",\"seedBase\":0}")).andExpect(status().isOk());
		mvc.perform(auth(get("/api/v1/budget/today"), token, null)).andExpect(status().isOk());

		clock.seoulNoon("2026-11-25");
		mvc.perform(auth(get("/api/v1/budget/seed-money"), token, null))
			.andExpect(jsonPath("$.pending.cycleEnd").value("2026-11-25"));
		mvc.perform(auth(post("/api/v1/budget/seed-money/entries"), token,
				"{\"cycleEnd\":\"2026-10-25\",\"choice\":\"GOAL\"}"))
			.andExpect(status().isConflict());
	}

}
