package com.flexable.api.budget;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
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
import java.util.ArrayList;
import java.util.List;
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
 * visits·date 날 정오에 오늘 쓸 수 있는 돈을 조회해(이때 자동 기록) 수입 거래와 추정 잔액을 본다.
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
		if (c.has("manual")) {
			long category = JSON.readTree(mvc.perform(get("/api/v1/categories").param("type", "INCOME")
				.header("Authorization", "Bearer " + token)).andReturn().getResponse()
				.getContentAsString(StandardCharsets.UTF_8)).get(0).get("id").asLong();
			for (JsonNode m : c.get("manual")) {
				clock.seoulNoon(m.get("date").asString());
				ObjectNode tx = JSON.createObjectNode().put("type", "INCOME").put("amount", m.get("amount").asLong())
					.put("categoryId", category).put("title", "월급")
					.put("occurredAt", m.get("date").asString() + "T12:00:00+09:00");
				call(post("/api/v1/transactions"), token, tx.toString(), 201);
			}
		}
		if (c.has("visits")) {
			for (JsonNode v : c.get("visits")) {
				clock.seoulNoon(v.asString());
				call(get("/api/v1/budget/today"), token, null, 200);
			}
		}
		clock.seoulNoon(c.get("date").asString());
		call(get("/api/v1/budget/today"), token, null, 200);
		if (c.has("deleteAuto") && c.get("deleteAuto").asBoolean()) {
			for (JsonNode t : incomes(token, c)) {
				call(delete("/api/v1/transactions/" + t.get("id").asLong()), token, null, 204);
			}
		}
		JsonNode today = call(get("/api/v1/budget/today"), token, null, 200);

		List<String> actual = new ArrayList<>();
		for (JsonNode t : incomes(token, c)) {
			actual.add(t.get("occurredAt").asString().substring(0, 10) + " " + t.get("amount").asLong());
		}
		List<String> expected = new ArrayList<>();
		c.get("incomes").forEach(i -> expected.add(i.get("date").asString() + " " + i.get("amount").asLong()));
		assertThat(actual).containsExactlyInAnyOrderElementsOf(expected);
		assertThat(today.get("estimatedBalance").asLong()).isEqualTo(c.get("estimatedBalance").asLong());
	}

	private JsonNode incomes(String token, JsonNode c) throws Exception {
		return call(get("/api/v1/transactions").param("from", c.get("start").asString())
			.param("to", c.get("date").asString()).param("type", "INCOME"), token, null, 200).get("items");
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
		return text.isEmpty() ? JSON.nullNode() : JSON.readTree(text);
	}
}
