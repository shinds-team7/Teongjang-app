package com.flexable.api.budget;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.UUID;
import java.util.stream.Stream;

import org.junit.jupiter.api.DynamicTest;
import org.junit.jupiter.api.TestFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * docs/policies.md §11 예시 표 = tests/policy/income.json. 케이스마다 새 회원으로 start 날 정오(서울)에 예산을 설정하고,
 * date 날 정오에 수입일 확인을 조회·답한다.
 */
@SpringBootTest
@AutoConfigureMockMvc
class IncomePolicyTest {

	private static final JsonMapper JSON = JsonMapper.builder().build();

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

		void seoulNoon(String date) {
			now = Instant.parse(date + "T03:00:00Z");
		}

		/** 토큰 만료는 실제 시각으로 검사하므로 가입(토큰 발급)은 지금 시각에 한다. */
		void realNow() {
			now = Instant.now();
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

	@TestFactory
	Stream<DynamicTest> incomePolicyCases() throws Exception {
		JsonNode root = JSON.readTree(Files.readString(Path.of("..", "tests", "policy", "income.json")));
		return root.get("cases").valueStream().map(c -> DynamicTest.dynamicTest(c.get("name").asString(), () -> run(c)));
	}

	private void run(JsonNode c) throws Exception {
		clock.realNow();
		String token = signup();
		clock.seoulNoon(c.get("start").asString());
		call(put("/api/v1/budget/settings"), token, settings(c.get("settings")), 200);

		clock.seoulNoon(c.get("date").asString());
		JsonNode income = call(get("/api/v1/budget/income"), token, null, 200);
		JsonNode pending = c.get("pending");
		if (pending.isNull()) {
			assertThat(income.get("pending").isNull()).as("확인할 수입일 없음").isTrue();
			return;
		}
		JsonNode p = income.get("pending");
		assertThat(p.get("payday").asString()).isEqualTo(pending.get("payday").asString());
		assertThat(p.get("amount").asLong()).isEqualTo(pending.get("amount").asLong());
		if (!c.has("answer")) {
			return;
		}

		ObjectNode body = ((ObjectNode) c.get("answer").deepCopy()).put("payday", p.get("payday").asString());
		JsonNode answered = call(post("/api/v1/budget/income"), token, body.toString(), 200);
		assertThat(answered.get("pending").isNull()).isTrue();
		assertThat(call(get("/api/v1/budget/income"), token, null, 200).get("pending").isNull()).as("다시 묻지 않음")
			.isTrue();
		// 같은 수입일에 두 번 답하면 409(기록이 두 번 생기지 않음)
		call(post("/api/v1/budget/income"), token, body.toString(), 409);

		JsonNode ex = c.get("after");
		JsonNode today = call(get("/api/v1/budget/today"), token, null, 200);
		assertThat(today.get("estimatedBalance").asLong()).isEqualTo(ex.get("estimatedBalance").asLong());
		String day = p.get("payday").asString();
		JsonNode list = call(get("/api/v1/transactions").param("from", day).param("to", day).param("type", "INCOME"),
				token, null, 200);
		assertThat(list.get("items").size()).isEqualTo(ex.get("incomeTransactions").asInt());
	}

	private static String settings(JsonNode s) {
		ObjectNode body = JSON.createObjectNode()
			.put("balance", s.get("balance").asLong())
			.put("payday", s.get("payday").asInt())
			.put("incomeAmount", s.get("incomeAmount").asLong())
			.put("cardUnpaid", 0)
			.put("seedBase", 0);
		body.putArray("fixedExpenses");
		body.putArray("protectedItems");
		return body.toString();
	}

	private String signup() throws Exception {
		String body = "{\"email\":\"policy-" + UUID.randomUUID()
				+ "@example.com\",\"password\":\"abcd1234\",\"agreeTerms\":true,\"agreePrivacy\":true}";
		return call(post("/api/v1/auth/signup"), null, body, 201).get("accessToken").asString();
	}

	private JsonNode call(MockHttpServletRequestBuilder req, String token, String body, int status) throws Exception {
		if (token != null) {
			req.header("Authorization", "Bearer " + token);
		}
		if (body != null) {
			req.contentType(MediaType.APPLICATION_JSON).content(body);
		}
		var res = mvc.perform(req).andReturn().getResponse();
		String text = res.getContentAsString(StandardCharsets.UTF_8);
		assertThat(res.getStatus()).as(text).isEqualTo(status);
		return JSON.readTree(text);
	}
}
