/// <reference types="node" />
import { createHash } from "node:crypto";
import { test, expect, type Locator, type Page } from "@playwright/test";
import appConfig from "../app.json";
const apiBase = "http://localhost:8080/api/v1";
const password = "Testpass1234";
// The form CTA reads 기록하기 for a new transaction and 저장하기 when editing.
const SAVE = /^(기록하기|저장하기)$/;
const email = () =>
  `frontend.${Date.now()}.${Math.random().toString(36).slice(2)}@example.com`;
async function signup(page: Page, address: string) {
  await page.goto("/");
  await page
    .getByRole("button", { name: "이메일로 로그인", exact: true })
    .click();
  await page.getByRole("button", { name: "회원가입", exact: true }).click();
  await expect(page).toHaveURL(/\/auth\/signup$/);
  await page.getByLabel("이메일", { exact: true }).fill(address);
  await page.getByLabel("비밀번호", { exact: true }).fill(password);
  await page.getByLabel("비밀번호 확인", { exact: true }).fill(password);
  await page
    .getByRole("checkbox", { name: "필수 서비스 이용약관 동의" })
    .click();
  await page
    .getByRole("checkbox", { name: "필수 개인정보 수집·이용 동의" })
    .click();
  await page.getByRole("button", { name: "가입하기", exact: true }).click();
  await expect(page).toHaveURL(/\/onboarding\/balance$/);
}
async function token(page: Page) {
  return page.evaluate(() => localStorage.getItem("flexable.service.token")!);
}
async function snapshot(page: Page, path: string) {
  const auth = await token(page);
  const response = await page.request.get(`${apiBase}${path}`, {
    headers: { Authorization: `Bearer ${auth}` },
  });
  expect(response.ok()).toBeTruthy();
  return response.json();
}
// 새로 가입해 설정을 마친 첫 홈은 가입 선물·출석 모달 뒤에 첫 홈 가이드를 한 번 띄운다.
async function skipGuide(page: Page) {
  const guide = page.getByRole("heading", {
    name: "+ 버튼으로 거래를 기록해요",
    exact: true,
  });
  await expect(guide).toBeVisible();
  await page.getByRole("button", { name: "건너뛰기", exact: true }).click();
  await expect(guide).toHaveCount(0);
}
// A new account's first home visit shows the coin gift modal once (docs/coin-plan.md); close it before using the home.
async function closeGift(page: Page) {
  await expect(
    page.getByRole("heading", { name: "신규가입 500코인 선물" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "확인", exact: true }).click();
  // The first visit of the day then attends by itself in the attendance modal.
  await expect(
    page.getByRole("heading", { name: "1번째 출석 시작", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "확인", exact: true }).click();
  await skipGuide(page);
}
async function login(page: Page, address: string) {
  await page
    .getByRole("button", { name: "이메일로 로그인", exact: true })
    .click();
  await page.getByLabel("이메일", { exact: true }).fill(address);
  await page.getByLabel("비밀번호", { exact: true }).fill(password);
  await page.getByRole("button", { name: "로그인", exact: true }).click();
}

test("real service lifecycle, retry idempotency, edits, logout and deletion", async ({
  page,
}) => {
  const address = email();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  let budgetWrites = 0;
  page.on("request", (r) => {
    if (r.method() === "PUT" && r.url().endsWith("/budget/settings"))
      budgetWrites++;
  });
  await signup(page, address);
  await page.getByLabel("생활비 잔액 (원)", { exact: true }).fill("1000000");
  // A refresh must recover the in-progress draft, with no server write yet.
  await page.reload();
  await expect(
    page.getByLabel("생활비 잔액 (원)", { exact: true }),
  ).toHaveValue("1,000,000");
  expect(budgetWrites).toBe(0);
  await page.getByRole("button", { name: "다음", exact: true }).click();
  await page.getByRole("button", { name: /^수입일 선택, / }).click();
  await page.getByRole("button", { name: "25일", exact: true }).click();
  await page
    .getByRole("button", { name: "25일로 정하기", exact: true })
    .click();
  await page.getByLabel("예정 수입액 (원)", { exact: true }).fill("2400000");
  await page.getByRole("button", { name: "다음", exact: true }).click();
  await page.getByRole("button", { name: "다음", exact: true }).click();
  await page
    .getByRole("button", { name: "+ 저축할 돈 추가", exact: true })
    .click();
  await page.getByLabel("이름", { exact: true }).fill("비상금");
  await page.getByLabel("금액 (원)", { exact: true }).fill("50000");
  let droppedUserLookup = false;
  await page.route("**/api/v1/me", (route) => {
    if (route.request().method() === "GET" && !droppedUserLookup) {
      droppedUserLookup = true;
      return route.abort("failed");
    }
    return route.continue();
  });
  await page.getByRole("button", { name: "완료", exact: true }).click();
  await expect(page.getByText(/연결이 불안정해요/)).toBeVisible();
  await expect(page).toHaveURL(/\/onboarding\/protect$/);
  expect(budgetWrites).toBe(1);
  await page.getByRole("button", { name: "완료", exact: true }).click();
  await expect(page).toHaveURL(/\/onboarding\/done$/);
  expect(budgetWrites).toBe(1);
  await page.getByRole("button", { name: "홈으로", exact: true }).click();
  await expect(page).toHaveURL(/\/home$/);
  await closeGift(page);
  // Web must not ask for OS notification access or silently enable the Android payment collector.
  await page.goto("/payment-notifications");
  await expect(page.getByText(/이 앱에는 아직 알림 수집/)).toBeVisible();
  await expect(
    page.getByRole("button", { name: "동의하고 자동 기록 켜기" }),
  ).toHaveCount(0);
  await page.goto("/home");
  await expect(
    page.getByText("아직 기록한 거래가 없어요", { exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: "test-results/service-home.png",
    fullPage: true,
  });
  const before = await snapshot(page, "/budget/today");
  // The record button sits in the tab bar: the list scrolls while it keeps its place.
  const record = page.getByRole("button", { name: "거래 추가", exact: true });
  const week = page.getByText("이번 주 쓸 수 있는 돈", { exact: true });
  // A shorter window guarantees the home list is taller than the screen.
  await page.setViewportSize({ width: 390, height: 640 });
  await expect(record).toBeInViewport();
  const fabY = (await record.boundingBox())!.y;
  const weekY = (await week.boundingBox())!.y;
  await page.mouse.move(195, 320);
  await page.mouse.wheel(0, 2000);
  await expect
    .poll(async () => (await week.boundingBox())!.y)
    .toBeLessThan(weekY);
  expect((await record.boundingBox())!.y).toBeCloseTo(fabY, 0);
  await page.setViewportSize({ width: 390, height: 844 });
  await record.click();
  // The web build cannot read images, so only the manual form is offered.
  await expect(
    page.getByRole("button", { name: "결제내역 스크린샷 등록", exact: true }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "직접 입력", exact: true }).click();
  await page.getByLabel("금액", { exact: true }).fill("1000000000000");
  await page.getByRole("button", { name: SAVE }).click();
  await expect(
    page.getByText("금액은 1원 이상, 1조 미만으로 입력해 주세요", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByLabel("금액", { exact: true })).toHaveValue(
    "1,000,000,000,000",
  );
  await page.getByLabel("금액", { exact: true }).fill("8500");
  await page.getByLabel("어디에 썼나요?", { exact: true }).fill("테스트 점심");
  await page.getByRole("button", { name: "+ 추가", exact: true }).click();
  await page
    .getByLabel("카테고리 이름 (20자 이내)", { exact: true })
    .fill("직접 만든 분류");
  await page.getByRole("button", { name: "추가하기", exact: true }).click();
  await expect(
    page.getByRole("radio", { name: "직접 만든 분류", exact: true }),
  ).toHaveAttribute("aria-checked", "true");
  const keys: string[] = [];
  let dropped = false;
  await page.route("**/api/v1/transactions", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    keys.push(route.request().headers()["idempotency-key"]);
    if (!dropped) {
      dropped = true;
      const real = await route.fetch();
      expect(real.status()).toBe(201);
      return route.abort("failed");
    }
    return route.continue();
  });
  await page.getByRole("button", { name: "다시 시도", exact: true }).click();
  await expect(
    page.getByText(
      "저장 여부를 확인하지 못했어요. 같은 내용으로 다시 확인할게요",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(page.getByLabel("어디에 썼나요?", { exact: true })).toHaveValue(
    "테스트 점심",
  );
  await page.getByRole("button", { name: "다시 시도", exact: true }).click();
  await expect(page).toHaveURL(/\/home$/);
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBe(keys[1]);
  const after = await snapshot(page, "/budget/today");
  expect(after.estimatedBalance).toBe(before.estimatedBalance - 8500);
  await expect(
    page.getByLabel(
      `오늘 쓸 수 있는 돈 ${after.todayAvailable.toLocaleString("ko-KR")}원`,
      { exact: true },
    ),
  ).toBeVisible();
  await page.getByRole("tab", { name: "내역", exact: true }).click();
  await expect(page.getByTestId("transaction-page-ALL").getByText("테스트 점심", { exact: true })).toBeVisible();
  // 내역 has no add button of its own; income is picked in the form opened by the tab bar + button.
  await expect(
    page.getByRole("button", { name: "+ 거래 추가", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("tab", { name: "홈", exact: true }).click();
  await page.getByRole("button", { name: "거래 추가", exact: true }).click();
  await page.getByRole("button", { name: "직접 입력", exact: true }).click();
  await expect(
    page.getByRole("tab", { name: "지출", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: "수입", exact: true }).click();
  await page.getByLabel("금액", { exact: true }).fill("50000");
  await page.getByRole("radio", { name: "급여", exact: true }).click();
  // 수입에는 제목 칸이 없고 카테고리 이름으로 기록한다
  await expect(
    page.getByLabel("어디서 받았나요?", { exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: SAVE }).click();
  await expect(page).toHaveURL(/\/home$/);
  await page.getByRole("tab", { name: "내역", exact: true }).click();
  await expect(
    page
      .getByRole("button", { name: /급여, 50,000원, 상세 보기/ })
      .getByText("+50,000원", { exact: true }),
  ).toBeVisible();
  await page.getByRole("tab", { name: "분석", exact: true }).click();
  await expect(
    page.getByText("기록한 지출 1건", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("수입 50,000원", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "이번 달", exact: true }).click();
  await expect(
    page.getByText("기록한 지출 1건", { exact: true }),
  ).toBeVisible();
  await page.getByRole("tab", { name: "내역", exact: true }).click();
  await page.getByRole("tab", { name: "전체", exact: true }).click();
  await page.getByRole("button", { name: /테스트 점심, .*상세 보기/ }).click();
  await page.getByLabel("금액", { exact: true }).fill("7000");
  // Adding a category while editing must preserve the unsaved amount.
  await page.getByRole("button", { name: "+ 추가", exact: true }).click();
  await page
    .getByLabel("카테고리 이름 (20자 이내)", { exact: true })
    .fill("수정 중 추가");
  await page.getByRole("button", { name: "추가하기", exact: true }).click();
  await expect(page.getByLabel("금액", { exact: true })).toHaveValue("7,000");
  await page.getByRole("button", { name: SAVE }).click();
  await expect(page).toHaveURL(/\/transactions$/);
  await expect(
    page.getByRole("button", { name: /테스트 점심, 7,000원/ }),
  ).toBeVisible();
  await page.getByRole("tab", { name: "마이", exact: true }).click();
  await page
    .getByRole("button", { name: "카테고리 관리", exact: true })
    .click();
  await page
    .getByRole("button", { name: "수정 중 추가 삭제", exact: true })
    .click();
  await expect(
    page.getByText(
      "기록한 거래와 예정 지출은 같은 종류의 다른 카테고리로 옮겨져요. 옮길 곳이 없으면 '기타'를 새로 만들어요",
      { exact: true },
    ),
  ).toBeVisible();
  await page.getByRole("button", { name: "삭제", exact: true }).last().click();
  // The hidden 내역 tab still lists the old category name until it regains focus, so count only what is visible.
  await expect(
    page.getByText("수정 중 추가", { exact: true }).filter({ visible: true }),
  ).toHaveCount(0);
  await page.goto("/transactions");
  await page.getByRole("button", { name: /테스트 점심, 7,000원/ }).click();
  await expect(
    page.getByRole("radio", { name: "기타", exact: true }),
  ).toHaveAttribute("aria-checked", "true");
  await page.route("**/api/v1/transactions/*", (route) =>
    route.request().method() === "DELETE"
      ? route.abort("failed")
      : route.continue(),
  );
  await page.getByRole("button", { name: "거래 삭제", exact: true }).click();
  await page.getByRole("button", { name: "삭제", exact: true }).click();
  await expect(page.getByText(/연결이 불안정해요/)).toBeVisible();
  await expect(page.getByLabel("금액", { exact: true })).toHaveValue("7,000");
  await page.unroute("**/api/v1/transactions/*");
  await page
    .getByRole("button", { name: "거래 삭제 다시 시도", exact: true })
    .click();
  await page.getByRole("button", { name: "삭제", exact: true }).click();
  await expect(page).toHaveURL(/\/transactions$/);
  await expect(page.getByText("테스트 점심", { exact: true })).toHaveCount(0);
  await page.getByRole("tab", { name: "마이", exact: true }).click();
  await page.getByRole("button", { name: "로그아웃", exact: true }).click();
  await page
    .getByRole("button", { name: "로그아웃", exact: true })
    .last()
    .click();
  await expect(page).toHaveURL(/8081\/$/);
  await login(page, address);
  await expect(page).toHaveURL(/\/home$/);
  await page.getByRole("tab", { name: "마이", exact: true }).click();
  await page.getByRole("button", { name: "계정 삭제", exact: true }).click();
  await page
    .getByLabel("삭제 확인용 비밀번호", { exact: true })
    .fill("Wrongpass123");
  await page.getByRole("button", { name: "계정 삭제", exact: true }).click();
  await page.getByRole("button", { name: "영구 삭제", exact: true }).click();
  await expect(
    page.getByText("비밀번호가 맞지 않아요. 다시 확인해 주세요", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByLabel("삭제 확인용 비밀번호", { exact: true }),
  ).toHaveValue("Wrongpass123");
  await page.getByLabel("삭제 확인용 비밀번호", { exact: true }).fill(password);
  await page.getByRole("button", { name: "계정 삭제", exact: true }).click();
  await page.getByRole("button", { name: "영구 삭제", exact: true }).click();
  await expect(page).toHaveURL(/8081\/$/);
  await login(page, address);
  await expect(
    page.getByText("이메일 또는 비밀번호가 맞지 않아요", { exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("비밀번호", { exact: true })).toHaveValue("");
  expect(errors).toEqual([]);
  await page.screenshot({
    path: "test-results/lifecycle-final.png",
    fullPage: true,
  });
});

test("changing input after a failed post-save step re-saves before finishing", async ({
  page,
}) => {
  const bodies: { protectedItems: { amount: number }[] }[] = [];
  page.on("request", (r) => {
    if (r.method() === "PUT" && r.url().endsWith("/budget/settings"))
      bodies.push(r.postDataJSON());
  });
  await signup(page, email());
  await page.getByLabel("생활비 잔액 (원)", { exact: true }).fill("1000000");
  await page.getByRole("button", { name: "다음", exact: true }).click();
  await page.getByRole("button", { name: /^수입일 선택, / }).click();
  await page.getByRole("button", { name: "25일", exact: true }).click();
  await page
    .getByRole("button", { name: "25일로 정하기", exact: true })
    .click();
  await page.getByLabel("예정 수입액 (원)", { exact: true }).fill("2400000");
  await page.getByRole("button", { name: "다음", exact: true }).click();
  await page.getByRole("button", { name: "다음", exact: true }).click();
  await page
    .getByRole("button", { name: "+ 저축할 돈 추가", exact: true })
    .click();
  await page.getByLabel("이름", { exact: true }).fill("비상금");
  await page.getByLabel("금액 (원)", { exact: true }).fill("1000");
  let droppedUserLookup = false;
  await page.route("**/api/v1/me", (route) => {
    if (route.request().method() === "GET" && !droppedUserLookup) {
      droppedUserLookup = true;
      return route.abort("failed");
    }
    return route.continue();
  });
  // The PUT succeeds but the follow-up user refresh fails, leaving the form editable.
  await page.getByRole("button", { name: "완료", exact: true }).click();
  await expect(page.getByText(/연결이 불안정해요/)).toBeVisible();
  expect(bodies.map((b) => b.protectedItems[0].amount)).toEqual([1000]);
  await page.getByLabel("금액 (원)", { exact: true }).fill("9000");
  await page.getByRole("button", { name: "완료", exact: true }).click();
  await expect(page).toHaveURL(/\/onboarding\/done$/);
  expect(bodies.map((b) => b.protectedItems[0].amount)).toEqual([1000, 9000]);
  const settings = await snapshot(page, "/budget/settings");
  expect(settings.protectedItems[0].amount).toBe(9000);
});

test("a new account sees the home guide once after the gift and attendance modals", async ({
  page,
}) => {
  await signup(page, email());
  await page.getByLabel("생활비 잔액 (원)", { exact: true }).fill("1000000");
  for (let i = 0; i < 3; i++)
    await page.getByRole("button", { name: "다음", exact: true }).click();
  await page.getByRole("button", { name: "완료", exact: true }).click();
  await page.getByRole("button", { name: "홈으로", exact: true }).click();
  await expect(page).toHaveURL(/\/home$/);
  // 가이드는 가입 선물·출석 모달이 닫힌 뒤에 뜬다
  const first = page.getByRole("heading", {
    name: "+ 버튼으로 거래를 기록해요",
    exact: true,
  });
  await expect(
    page.getByRole("heading", { name: "신규가입 500코인 선물" }),
  ).toBeVisible();
  await expect(first).toHaveCount(0);
  await page.getByRole("button", { name: "확인", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "1번째 출석 시작", exact: true }),
  ).toBeVisible();
  await expect(first).toHaveCount(0);
  await page.getByRole("button", { name: "확인", exact: true }).click();
  await expect(first).toBeVisible();
  await expect(
    page.getByRole("button", { name: "이전", exact: true }),
  ).toBeDisabled();
  await expect(page.locator("circle#home-guide-highlight")).toHaveCount(1);
  await expect(
    page.getByText("카드 결제 자동 기록도 지원해요.", { exact: false }),
  ).toBeVisible();
  // 실제 버튼·카드를 차례로 비춘다: + 버튼 → 오늘 쓸 수 있는 돈 → 캐릭터 → … → 하단 탭(마이)
  await page.getByRole("button", { name: "다음", exact: true }).click();
  await page.getByRole("button", { name: "이전", exact: true }).click();
  await expect(first).toBeVisible();
  await page.getByRole("button", { name: "다음", exact: true }).click();
  await page.getByRole("button", { name: "다음", exact: true }).click();
  await expect(
    page.getByRole("heading", {
      name: "캐릭터를 누르면 상점을 볼 수 있어요",
      exact: true,
    }),
  ).toBeVisible();
  const startButton = page.getByRole("button", {
    name: "시작하기",
    exact: true,
  });
  // 단계를 넘기면 다음 자리를 재는 동안 설명 카드가 잠깐 빠지므로, 버튼이 다시 보일 때까지 기다린다
  const stepButton = page.getByRole("button", { name: /^(다음|시작하기)$/ });
  await expect(page.getByText("3 / 11", { exact: true })).toBeVisible();
  for (let i = 0; i < 15; i++) {
    await expect(stepButton).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /^(내역|분석)$/, exact: true }),
    ).toHaveCount(0);
    if (await page.getByRole("heading", { name: "마이", exact: true }).isVisible()) break;
    await stepButton.click();
  }
  await expect(
    page.getByRole("heading", { name: "마이", exact: true }),
  ).toBeVisible();
  await expect(startButton).toHaveCount(0);
  await page.getByRole("button", { name: "다음", exact: true }).click();
  await expect(page.getByRole("heading", { name: "카드 결제 알림을 자동으로 기록해요", exact: true })).toBeVisible();
  await expect(page.getByText(/동의하고 알림 접근을 허용한 뒤 켜 주세요/)).toBeVisible();
  await expect(page.getByText("10 / 11", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "다음", exact: true }).click();
  const budgetGuide = page.getByRole("heading", { name: "알림창에서 오늘 남은 예산을 봐요", exact: true });
  await expect(budgetGuide).toBeVisible();
  await expect(page.getByText(/기본은 꺼져 있고, 직접 켤 때 알림 권한을 요청해요/)).toBeVisible();
  await expect(page.getByText("11 / 11", { exact: true })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("guide-budget-notification.png"), animations: "disabled" });
  await page.getByRole("button", { name: "이전", exact: true }).click();
  await expect(page.getByRole("heading", { name: "카드 결제 알림을 자동으로 기록해요", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "다음", exact: true }).click();
  await expect(budgetGuide).toBeVisible();
  await startButton.click();
  await expect(first).toHaveCount(0);
  // 다시 홈에 와도 반복하지 않는다
  await page.reload();
  await expect(page.getByRole("button", { name: "거래 추가" })).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(first).toHaveCount(0);
  // 마이에서 다시 볼 수 있다
  await page.setViewportSize({ width: 390, height: 600 });
  const homeContent = page.getByLabel("홈 내용", { exact: true });
  await homeContent.evaluate((node) => {
    node.scrollTop = node.scrollHeight;
  });
  await expect
    .poll(() => homeContent.evaluate((node) => node.scrollTop))
    .toBeGreaterThan(0);
  await page.getByRole("tab", { name: "마이", exact: true }).click();
  await page
    .getByRole("button", { name: "사용 가이드 다시 보기", exact: true })
    .click();
  await expect(page).toHaveURL(/\/home$/);
  await expect(first).toBeVisible();
  await expect
    .poll(() => homeContent.evaluate((node) => node.scrollTop))
    .toBe(0);
  await page.screenshot({
    path: test.info().outputPath("guide-replay.png"),
    animations: "disabled",
  });
  await page.getByRole("button", { name: "건너뛰기", exact: true }).click();
  await expect(first).toHaveCount(0);
});

test("re-entering the balance in settings does not subtract earlier spending again", async ({
  page,
}) => {
  await signup(page, email());
  await page.getByLabel("생활비 잔액 (원)", { exact: true }).fill("1000000");
  // 잔액 다음 단계: 수입 → 고정지출 → 매달 저축할 돈
  for (let i = 0; i < 3; i++)
    await page.getByRole("button", { name: "다음", exact: true }).click();
  await page.getByRole("button", { name: "완료", exact: true }).click();
  await page.getByRole("button", { name: "홈으로", exact: true }).click();
  await expect(page).toHaveURL(/\/home$/);
  await closeGift(page);
  const auth = await token(page);
  const categories = await (
    await page.request.get(`${apiBase}/categories?type=EXPENSE`, {
      headers: { Authorization: `Bearer ${auth}` },
    })
  ).json();
  const spent = await page.request.post(`${apiBase}/transactions`, {
    headers: { Authorization: `Bearer ${auth}` },
    data: {
      type: "EXPENSE",
      amount: 100000,
      categoryId: categories[0].id,
      title: "장보기",
    },
  });
  expect(spent.status()).toBe(201);
  expect((await snapshot(page, "/budget/today")).estimatedBalance).toBe(900000);
  // The bank now shows 900,000. Re-enter only the balance, without touching the time.
  await page.getByRole("tab", { name: "마이", exact: true }).click();
  await page
    .getByRole("button", { name: "예산 설정 바꾸기", exact: true })
    .click();
  await expect(page).toHaveURL(/\/budget\/settings$/);
  const balance = page.getByRole("textbox", {
    name: "생활비 잔액 (원)",
    exact: true,
  });
  await expect(balance).toHaveValue("1,000,000");
  await balance.fill("900000");
  await page.getByRole("button", { name: "저장하기", exact: true }).click();
  await expect(page).toHaveURL(/\/my$/);
  expect((await snapshot(page, "/budget/today")).estimatedBalance).toBe(900000);
});

test("onboarding has five steps: balance with savings, income with card bills, and quick fixed-expense chips", async ({
  page,
}) => {
  const blue = "rgb(0, 70, 255)";
  const grey = "rgb(237, 240, 245)";
  const background = (locator: Locator) =>
    locator.evaluate((node) => getComputedStyle(node).backgroundColor);
  await signup(page, email());
  await expect(page.getByText("예산 설정하기", { exact: true })).toBeVisible();
  await expect(
    page.getByText("통장의 지금 잔액과 모아둔 돈을 적어주세요", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByText("1/5", { exact: true })).toBeVisible();
  await page.getByLabel("생활비 잔액 (원)", { exact: true }).fill("1000000");
  await page.getByLabel("모아둔 돈 (원)", { exact: true }).fill("500000");
  await page.getByRole("button", { name: "다음", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "수입일 선택, 31일", exact: true }),
  ).toBeVisible();
  await expect(page.getByText(/지금 잔액에 더하지 않아요/)).toHaveCount(0);
  await page.getByLabel("카드 미결제액 (원)", { exact: true }).fill("30000");
  await page.getByRole("button", { name: "다음", exact: true }).click();
  const chip = page.getByRole("button", { name: "월세 추가", exact: true });
  await expect(page.getByText("3/5", { exact: true })).toBeVisible();
  expect(await background(chip)).toBe(grey);
  expect(
    await background(
      page.getByRole("button", { name: "거래내역서 PDF 등록", exact: true }),
    ),
  ).toBe(grey);
  await chip.click();
  expect(await background(chip)).toBe(blue);
  expect(
    await background(page.getByRole("button", { name: "확인", exact: true })),
  ).toBe(blue);
  await expect(
    page.getByRole("button", { name: "+ 고정지출 추가", exact: true }),
  ).toHaveCSS("opacity", "0.4");
  await page.getByRole("button", { name: "취소", exact: true }).click();
  expect(await background(chip)).toBe(grey);
  await page.getByRole("button", { name: "다음", exact: true }).click();
  await expect(
    page.getByText("매달 얼마씩 저축할까요?", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "완료", exact: true }).click();
  await expect(page).toHaveURL(/\/onboarding\/done$/);
  const settings = await snapshot(page, "/budget/settings");
  expect(settings).toMatchObject({
    balance: 1000000,
    seedBase: 500000,
    cardUnpaid: 30000,
    payday: 31,
  });
});

test("budget settings edit every saved value on one screen, with the payday wheel and quick fixed-expense names", async ({
  page,
}) => {
  await signup(page, email());
  await page.getByLabel("생활비 잔액 (원)", { exact: true }).fill("1000000");
  await page.getByRole("button", { name: "다음", exact: true }).click();
  // 처음 수입일 단계: 왼쪽 [매달 말일], 오른쪽 날짜 버튼은 기본 31일(말일)
  await expect(
    page.getByRole("button", { name: "수입일 선택, 31일", exact: true }),
  ).toBeVisible();
  for (let i = 0; i < 2; i++)
    await page.getByRole("button", { name: "다음", exact: true }).click();
  await page.getByRole("button", { name: "완료", exact: true }).click();
  await page.getByRole("button", { name: "홈으로", exact: true }).click();
  await expect(page).toHaveURL(/\/home$/);
  await closeGift(page);

  await page.getByRole("tab", { name: "마이", exact: true }).click();
  await page
    .getByRole("button", { name: "예산 설정 바꾸기", exact: true })
    .click();
  await expect(page).toHaveURL(/\/budget\/settings$/);
  // 저장된 값이 모두 한 화면에 순서대로 보인다
  for (const name of [
    "생활비 잔액",
    "매달 수입일",
    "예정 수입액",
    "고정지출",
    "카드 미결제액",
    "모아둔 돈",
    "매달 저축할 돈",
  ])
    await expect(
      page.getByRole("heading", { name, exact: true }),
    ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "수입일 선택, 31일", exact: true }),
  ).toBeVisible();

  // 휠에서 날짜를 고르고, 다시 [매달 말일]로 바꾼다
  await page.getByRole("button", { name: "수입일 선택, 31일" }).click();
  await page.getByRole("button", { name: "10일", exact: true }).click();
  await page
    .getByRole("button", { name: "10일로 정하기", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "수입일 선택, 10일", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "매달 말일", exact: true }).click();
  // 마친 온보딩 화면이 스택 아래에 남아 있어 맨 위 화면(마지막)을 본다
  await expect(
    page.getByText("매달 말일에 맞춰 계산해요").last(),
  ).toBeVisible();

  // 빠른 추가: 이름이 채워진 항목이 열린다. [취소]는 추가 중인 항목을 없앤다
  await page.getByRole("button", { name: "전기세 추가", exact: true }).click();
  await expect(page.getByLabel("이름", { exact: true })).toHaveValue("전기세");
  await page.getByRole("button", { name: "취소", exact: true }).click();
  await expect(page.getByLabel("이름", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "월세 추가", exact: true }).click();
  await page.getByLabel("금액 (원)", { exact: true }).fill("700000");
  // 매달 나가는 날은 1~31 달력 창에서 고른다
  await page
    .getByRole("button", { name: "매달 나가는 날, 고르기", exact: true })
    .click();
  await page.getByRole("button", { name: "5일", exact: true }).click();
  await page.getByRole("button", { name: "5일로 정하기", exact: true }).click();
  await page.getByRole("button", { name: "확인", exact: true }).click();
  await expect(
    page.getByText("월세 · 700,000원 · 매달 5일", { exact: true }),
  ).toBeVisible();
  // 웹 스택에 가려진 온보딩 화면이 남아 있어 role로 보이는 칸만 찾는다
  await page
    .getByRole("textbox", { name: "카드 미결제액 (원)", exact: true })
    .fill("50000");
  await page.getByRole("button", { name: "저장하기", exact: true }).click();
  await expect(page).toHaveURL(/\/my$/);

  const settings = await snapshot(page, "/budget/settings");
  expect(settings.payday).toBe(31);
  expect(settings.cardUnpaid).toBe(50000);
  expect(
    settings.fixedExpenses.map(
      (x: { name: string; amount: number; day: number }) => [
        x.name,
        x.amount,
        x.day,
      ],
    ),
  ).toEqual([["월세", 700000, 5]]);
  // 다시 들어오면 고친 값이 그대로다
  await page
    .getByRole("button", { name: "예산 설정 바꾸기", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "수입일 선택, 31일", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("월세 · 700,000원 · 매달 5일", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("textbox", { name: "카드 미결제액 (원)", exact: true }),
  ).toHaveValue("50,000");
});

test("onboarding saves the money already set aside, and the payday prompt moves savings into seed money (pending answer mocked)", async ({
  page,
}) => {
  await signup(page, email());
  await page.getByLabel("생활비 잔액 (원)", { exact: true }).fill("1000000");
  await page.getByLabel("모아둔 돈 (원)", { exact: true }).fill("500000");
  for (let i = 0; i < 3; i++)
    await page.getByRole("button", { name: "다음", exact: true }).click();
  await expect(
    page.getByText("매달 얼마씩 저축할까요?", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "+ 저축할 돈 추가", exact: true })
    .click();
  await page.getByLabel("이름", { exact: true }).fill("적금");
  await page.getByLabel("금액 (원)", { exact: true }).fill("300000");
  await page.getByRole("button", { name: "완료", exact: true }).click();
  await expect(page).toHaveURL(/\/onboarding\/done$/);
  expect((await snapshot(page, "/budget/settings")).seedBase).toBe(500000);
  await page.getByRole("button", { name: "홈으로", exact: true }).click();
  await expect(page).toHaveURL(/\/home$/);
  await closeGift(page);
  await expect(
    page.getByLabel("시드머니 500,000원", { exact: true }),
  ).toBeVisible();
  // The real prompt needs a finished pay cycle, so the pending answer is mocked; the POST body is what matters.
  let posted: unknown;
  const pending = {
    cycleEnd: "2026-10-25",
    payday: "2026-10-26",
    goalAmount: 300000,
    allAmount: 950000,
  };
  await page.route(`${apiBase}/budget/seed-money`, (route) =>
    route.fulfill({
      json: {
        base: 500000,
        saved: posted ? 120000 : 0,
        total: posted ? 620000 : 500000,
        monthlyGoal: 300000,
        movable: 700000,
        pending: posted ? null : pending,
        entries: [],
      },
    }),
  );
  await page.route(`${apiBase}/budget/seed-money/entries`, (route) => {
    posted = route.request().postDataJSON();
    return route.fulfill({ status: 201, json: {} });
  });
  await page.reload();
  await expect(
    page.getByText("이번 달 모은 돈을 시드머니에 반영할까요?", { exact: true }),
  ).toBeVisible();
  // The modal opens with the monthly goal picked; amounts come from the server as-is.
  await expect(
    page.getByRole("radio", { name: "매달 저축할 돈 300,000원", exact: true }),
  ).toHaveAttribute("aria-checked", "true");
  await expect(
    page.getByRole("radio", {
      name: "실제로 모은 돈 전부 950,000원",
      exact: true,
    }),
  ).toBeVisible();
  await page.screenshot({ path: "test-results/service-seed-prompt.png" });
  // "Later" closes it for now; a reload brings it back while the cycle is still pending.
  await page.getByRole("button", { name: "나중에", exact: true }).click();
  await expect(
    page.getByText("이번 달 모은 돈을 시드머니에 반영할까요?", { exact: true }),
  ).toBeHidden();
  await page.reload();
  await page.getByRole("radio", { name: "직접 입력", exact: true }).click();
  await page.getByLabel("반영할 금액 (원)", { exact: true }).fill("120000");
  await page.getByRole("button", { name: "반영하기", exact: true }).click();
  await expect(
    page.getByLabel("시드머니 620,000원", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("이번 달 모은 돈을 시드머니에 반영할까요?", { exact: true }),
  ).toBeHidden();
  expect(posted).toEqual({
    cycleEnd: "2026-10-25",
    choice: "MANUAL",
    amount: 120000,
  });
  await page.screenshot({
    path: "test-results/service-seed-money.png",
    fullPage: true,
  });
});

test("payday income check: the home asks whether the expected income came in and records it only when asked (pending answer mocked)", async ({
  page,
}) => {
  await signup(page, email());
  await page.getByLabel("생활비 잔액 (원)", { exact: true }).fill("300000");
  for (let i = 0; i < 3; i++)
    await page.getByRole("button", { name: "다음", exact: true }).click();
  await expect(
    page.getByText("매달 얼마씩 저축할까요?", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "완료", exact: true }).click();
  await expect(page).toHaveURL(/\/onboarding\/done$/);
  await page.getByRole("button", { name: "홈으로", exact: true }).click();
  await expect(page).toHaveURL(/\/home$/);
  await closeGift(page);
  // A real payday needs a finished cycle, so the pending answer is mocked; the POST body is what matters.
  const question = "12월 1일 수입이 들어왔나요?";
  const bodies: unknown[] = [];
  await page.route(`${apiBase}/budget/income`, (route) => {
    if (route.request().method() === "POST") {
      bodies.push(route.request().postDataJSON());
      return route.fulfill({ json: { pending: null } });
    }
    return route.fulfill({
      json: {
        pending: bodies.length
          ? null
          : { payday: "2026-12-01", amount: 2500000 },
      },
    });
  });
  await page.reload();
  await expect(page.getByText(question, { exact: true })).toBeVisible();
  await expect(
    page.getByText(/예정 수입 2,500,000원을 수입으로 기록하면/),
  ).toBeVisible();
  await page.screenshot({ path: "test-results/service-income-check.png" });
  // A different amount is typed and recorded as is; cancel goes back without saving.
  await page.getByRole("button", { name: "금액이 달라요", exact: true }).click();
  await page.getByRole("button", { name: "취소", exact: true }).click();
  expect(bodies).toEqual([]);
  await page.getByRole("button", { name: "금액이 달라요", exact: true }).click();
  await page
    .getByLabel("실제로 받은 금액 (원)", { exact: true })
    .fill("2300000");
  await page
    .getByRole("button", { name: "이 금액으로 기록", exact: true })
    .click();
  await expect(page.getByText(question, { exact: true })).toBeHidden();
  expect(bodies).toEqual([
    { payday: "2026-12-01", record: true, amount: 2300000 },
  ]);
});

test("seed money card: + sends money from the current budget, the card opens the history with an edit button at the bottom", async ({
  page,
}) => {
  await signup(page, email());
  await page.getByLabel("생활비 잔액 (원)", { exact: true }).fill("1000000");
  await page.getByLabel("모아둔 돈 (원)", { exact: true }).fill("500000");
  for (let i = 0; i < 3; i++)
    await page.getByRole("button", { name: "다음", exact: true }).click();
  await page
    .getByRole("button", { name: "+ 저축할 돈 추가", exact: true })
    .click();
  await page.getByLabel("이름", { exact: true }).fill("적금");
  await page.getByLabel("금액 (원)", { exact: true }).fill("300000");
  await page.getByRole("button", { name: "완료", exact: true }).click();
  await page.getByRole("button", { name: "홈으로", exact: true }).click();
  await expect(page).toHaveURL(/\/home$/);
  await closeGift(page);
  await expect(
    page.getByLabel("시드머니 500,000원", { exact: true }),
  ).toBeVisible();

  // [+] sends money from the current budget at any time; more than the spendable money is refused in the window.
  await page
    .getByRole("button", { name: "시드머니로 돈 보내기", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "시드머니로 보내기", exact: true }),
  ).toBeVisible();
  await page.getByLabel("보낼 금액 (원)", { exact: true }).fill("99999999");
  await expect(
    page.getByText(/보낼 수 있는 돈\(.*\)보다 많아요/),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "보내기", exact: true }),
  ).toBeDisabled();
  await page.getByLabel("보낼 금액 (원)", { exact: true }).fill("100000");
  await page.getByRole("button", { name: "보내기", exact: true }).click();
  await expect(
    page.getByLabel("시드머니 600,000원", { exact: true }),
  ).toBeVisible();

  // Edit the full amount, including prior transfers, without changing the living-expense balance.
  await page
    .getByRole("button", { name: "시드머니 모은 기록 보기", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "시드머니 모은 기록", exact: true }),
  ).toBeVisible();
  await expect(page.getByText(/ · 바로 보냄$/)).toBeVisible();
  await page
    .getByRole("button", { name: "시드머니 수정", exact: true })
    .click();
  const edit = page.getByRole("dialog").filter({ hasText: "시드머니 수정" });
  const beforeEdit = await snapshot(page, "/budget/today");
  await edit
    .getByLabel("지금까지 모은 돈 (원)", { exact: true })
    .fill("200000");
  await edit.getByRole("button", { name: "저장", exact: true }).click();
  await expect(
    page.getByLabel("시드머니 200,000원", { exact: true }),
  ).toBeVisible();
  expect((await snapshot(page, "/budget/today")).estimatedBalance).toBe(
    beforeEdit.estimatedBalance,
  );
  expect((await snapshot(page, "/budget/settings")).seedBase).toBe(500000);
});

test("public deletion without budget setup and offline failure preserves credentials", async ({
  page,
}) => {
  const address = email();
  await signup(page, address);
  await page.goto("/delete-account");
  await page.getByLabel("이메일", { exact: true }).fill(address);
  await page.getByLabel("삭제 확인용 비밀번호", { exact: true }).fill(password);
  await page.route("**/api/v1/me", (route) =>
    route.request().method() === "DELETE"
      ? route.abort("failed")
      : route.continue(),
  );
  await page.getByRole("button", { name: "계정 삭제", exact: true }).click();
  await page.getByRole("button", { name: "영구 삭제", exact: true }).click();
  await expect(page.getByText(/연결이 불안정해요/)).toBeVisible();
  await expect(
    page.getByLabel("삭제 확인용 비밀번호", { exact: true }),
  ).toHaveValue(password);
  expect(await token(page)).toBeTruthy();
  await page.unroute("**/api/v1/me");
  await page.getByRole("button", { name: "계정 삭제", exact: true }).click();
  await page.getByRole("button", { name: "영구 삭제", exact: true }).click();
  await expect(
    page.getByText("계정과 모든 기록을 삭제했어요", { exact: true }),
  ).toBeVisible();
  expect(await token(page)).toBeNull();
  const denied = await page.request.post(`${apiBase}/auth/login`, {
    data: { email: address, password },
  });
  expect(denied.status()).toBe(401);
  expect((await denied.json()).code).toBe("INVALID_CREDENTIALS");
});

test("expired token returns to start; public routes remain accessible", async ({
  page,
}) => {
  await page.goto("/");
  // 첫 화면이 저장소를 다 읽은 뒤에 토큰을 넣는다. 먼저 넣으면 첫 페이지가 이 토큰으로 /me를 보내
  // 401을 받고 토큰을 지운 채 새로고침돼, 다시 연 페이지에는 만료 안내가 뜨지 않는다(CI 10-16).
  await expect(
    page.getByRole("button", { name: "카카오 로그인", exact: true }),
  ).toBeVisible();
  await page.evaluate(() =>
    localStorage.setItem("flexable.service.token", "expired-test-token"),
  );
  await page.reload();
  await expect(
    page.getByRole("button", { name: "카카오 로그인", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("다시 로그인해 주세요", { exact: true }),
  ).toBeVisible();
  expect(await token(page)).toBeNull();
  await page.goto("/privacy");
  await expect(
    page.getByText(
      "- 시행일: 2026년 10월 28일(웹사이트 연동은 그 전에 동의한 이용자에게 동의한 때부터)",
      { exact: true },
    ),
  ).toBeVisible();
  await page.goto("/support");
  await expect(
    page.getByText(`앱 버전 ${appConfig.expo.version}`, { exact: true }),
  ).toBeVisible();
  // 시연은 웹사이트 저장소(flexable-web)의 /m 으로 옮겼다. 시작 화면에는 링크만 남는다.
  await page.goto("/");
  await expect(page.getByText("시연 보기", { exact: true })).toBeVisible();
});

test("approved legal copy and public terms link preserve signup input", async ({
  page,
}) => {
  await page.goto("/auth/signup");
  await expect(
    page.getByText("만 14세 이상만 가입할 수 있어요", { exact: true }),
  ).toBeVisible();
  await page.getByLabel("이메일", { exact: true }).fill("draft@example.com");
  await page
    .getByRole("button", { name: "서비스 이용약관 보기", exact: true })
    .click();
  await expect(page).toHaveURL(/\/terms$/);
  await expect(
    page.getByText(/^이 약관은 2026년 10월 28일부터 시행합니다\./),
  ).toBeVisible();
  await page.getByRole("button", { name: "뒤로 가기", exact: true }).click();
  await expect(page.getByLabel("이메일", { exact: true })).toHaveValue(
    "draft@example.com",
  );
  await page.setViewportSize({ width: 360, height: 800 });
  await page.screenshot({
    path: "test-results/signup-360.png",
    fullPage: true,
  });
  const fs = await import("node:fs/promises");
  for (const [route, file] of [
    ["/privacy", "privacy-policy.md"],
    ["/terms", "terms.md"],
  ] as const) {
    const source = await fs.readFile(`../docs/play-store/${file}`, "utf8");
    const body = source.replace(/\r/g, "").split("\n---\n")[1].trim();
    await page.goto(route);
    // Read the page only after it has rendered (an empty body was read once right after load).
    await expect(
      page.getByText(/^텅장관리 (개인정보처리방침|서비스 이용약관)$/),
    ).toBeVisible();
    const text = await page.locator("body").innerText();
    for (const line of body
      .split("\n")
      .filter((x) => x.trim() && !/^\|[-| ]+\|$/.test(x))) {
      if (line.startsWith("|")) {
        for (const cell of line.split("|").slice(1, -1))
          expect(text).toContain(cell.trim());
      } else
        expect(text).toContain(line.replace(/^## /, "").replace(/\*\*/g, ""));
    }
  }
});

test("start screen offers kakao, google and email with policy links at the bottom", async ({
  page,
}) => {
  await page.goto("/");
  const buttons = [
    "카카오 로그인",
    "Google 계정으로 로그인",
    "이메일로 로그인",
  ].map((name) => page.getByRole("button", { name, exact: true }));
  for (const button of buttons) await expect(button).toBeVisible();
  await expect(
    page.getByRole("button", { name: "이미 계정이 있어요", exact: true }),
  ).toHaveCount(0);
  const boxes = await Promise.all(buttons.map((b) => b.boundingBox()));
  for (const box of boxes) {
    expect(box!.width).toBeCloseTo(boxes[0]!.width, 0);
    expect(box!.height).toBeGreaterThanOrEqual(54);
  }
  expect(boxes[0]!.y).toBeLessThan(boxes[1]!.y);
  expect(boxes[1]!.y).toBeLessThan(boxes[2]!.y);
  await expect(
    page.getByText(
      "계속하면 이용약관과 개인정보처리방침에 동의하는 것으로 봐요. 만 14세 이상만 이용할 수 있어요.",
      { exact: true },
    ),
  ).toBeVisible();
  const terms = page.getByRole("link", { name: "이용약관", exact: true });
  const privacy = page.getByRole("link", {
    name: "개인정보처리방침",
    exact: true,
  });
  const termsBox = (await terms.boundingBox())!;
  const privacyBox = (await privacy.boundingBox())!;
  // One small line below the buttons, each still easy to tap.
  expect(Math.abs(termsBox.y - privacyBox.y)).toBeLessThan(2);
  expect(termsBox.y).toBeGreaterThan(boxes[2]!.y + boxes[2]!.height);
  expect(privacyBox.height).toBeGreaterThanOrEqual(44);
  await page.screenshot({ path: "test-results/start-390.png", fullPage: true });
  await privacy.click();
  await expect(page).toHaveURL(/\/privacy$/);
});

test("email login keeps password help and signup on one line under the login button", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: "이메일로 로그인", exact: true })
    .click();
  await expect(page).toHaveURL(/\/auth\/login$/);
  const submit = (await page
    .getByRole("button", { name: "로그인", exact: true })
    .boundingBox())!;
  const forgot = page.getByRole("button", {
    name: "비밀번호 찾기",
    exact: true,
  });
  const join = page.getByRole("button", { name: "회원가입", exact: true });
  const f = (await forgot.boundingBox())!;
  const j = (await join.boundingBox())!;
  expect(Math.abs(f.y - j.y)).toBeLessThan(2);
  expect(f.x + f.width).toBeLessThan(j.x);
  expect(f.x).toBeLessThan(submit.x + 8);
  expect(j.x + j.width).toBeGreaterThan(submit.x + submit.width - 8);
  expect(f.y).toBeGreaterThanOrEqual(submit.y + submit.height - 1);
  expect(f.y).toBeLessThan(submit.y + submit.height + 24);
  expect(f.height).toBeGreaterThanOrEqual(44);
  expect(j.height).toBeGreaterThanOrEqual(44);
  await forgot.click();
  await expect(page.getByText(/비밀번호 재설정은 준비 중이에요/)).toBeVisible();
  await join.click();
  await expect(page).toHaveURL(/\/auth\/signup$/);
});

// Client side only: the login answer is mocked. The server rule (a linked account is sent back to its
// social method even with the right password) is covered by the backend OAuthFlowTest.
test("email login of a google-linked account explains it and starts google login (login answer mocked)", async ({
  page,
}) => {
  await page.route("**/api/v1/auth/login", (route) =>
    route.fulfill({
      status: 401,
      json: {
        code: "SOCIAL_ACCOUNT",
        message: "Google로 가입한 계정이에요. Google로 로그인해 주세요",
        provider: "google",
      },
    }),
  );
  await page.route("**/api/v1/auth/oauth/providers", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const response = await route.fetch();
    await route.fulfill({ response, json: { providers: ["kakao", "google"] } });
  });
  await page.route("**/api/v1/auth/oauth/google/start**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<p>google</p>" }),
  );
  await page.goto("/auth/login");
  await page.getByLabel("이메일", { exact: true }).fill(email());
  await page.getByLabel("비밀번호", { exact: true }).fill(password);
  await page.getByRole("button", { name: "로그인", exact: true }).click();
  await expect(
    page.getByText("Google로 가입한 계정이에요. Google로 로그인해 주세요", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "카카오 로그인", exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Google 계정으로 로그인", exact: true })
    .click();
  await page.waitForURL(/\/api\/v1\/auth\/oauth\/google\/start\?/);
});

test("social login tells the user when the server has that method turned off", async ({
  page,
}) => {
  // The local backend has no Kakao or Google keys, so the provider list is empty.
  await page.goto("/");
  await page
    .getByRole("button", { name: "카카오 로그인", exact: true })
    .click();
  await expect(
    page.getByText("지금은 이 로그인 방법을 쓸 수 없어요", { exact: true }),
  ).toBeVisible();
  await expect(page).toHaveURL(/8081\/$/);
  await expect(
    page.getByRole("button", { name: "Google 계정으로 로그인", exact: true }),
  ).toBeEnabled();
});

// Client side only: the exchange answer is mocked here. The real server round trip (state, code,
// verifier check, user creation) is covered by the backend OAuthFlowTest.
test("social login binds the code to this tab's verifier and signs in once (exchange answer mocked)", async ({
  page,
}) => {
  const signed = await page.request.post(`${apiBase}/auth/signup`, {
    data: { email: email(), password, agreeTerms: true, agreePrivacy: true },
  });
  expect(signed.ok()).toBeTruthy();
  const auth = await signed.json();
  await page.route("**/api/v1/auth/oauth/providers", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const response = await route.fetch();
    await route.fulfill({ response, json: { providers: ["kakao", "google"] } });
  });
  // Stand in for the server's start page (which would forward to Kakao).
  await page.route("**/api/v1/auth/oauth/kakao/start**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<p>kakao</p>" }),
  );
  await page.goto("/");
  await page
    .getByRole("button", { name: "카카오 로그인", exact: true })
    .click();
  await page.waitForURL(/\/api\/v1\/auth\/oauth\/kakao\/start\?/);
  const start = new URL(page.url());
  expect(start.searchParams.get("redirectUri")).toBe(
    "http://localhost:8081/oauth/callback",
  );
  const challenge = start.searchParams.get("codeChallenge")!;
  expect(challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
  await page.goto("/privacy");
  // Kept per tab, so it survives the full-page trip but another tab cannot overwrite it.
  const verifier = await page.evaluate(() =>
    sessionStorage.getItem("flexable.service.oauth.verifier"),
  );
  expect(verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(createHash("sha256").update(verifier!).digest("base64url")).toBe(
    challenge,
  );
  // Stand in for the provider and the server: they would now redirect back with a one-time code,
  // and the mocked exchange answers with a real session of a test account.
  const exchanged: unknown[] = [];
  await page.route("**/api/v1/auth/oauth/exchange", async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    exchanged.push(route.request().postDataJSON());
    const response = await route.fetch();
    await route.fulfill({ response, status: 200, json: auth });
  });
  await page.goto("/oauth/callback?code=test-code");
  await expect(page).toHaveURL(/\/onboarding\/balance$/);
  expect(exchanged).toEqual([{ code: "test-code", codeVerifier: verifier }]);
  expect(await token(page)).toBe(auth.accessToken);
  expect(
    await page.evaluate(() =>
      sessionStorage.getItem("flexable.service.oauth.verifier"),
    ),
  ).toBeNull();
});

test("social login errors explain what happened and lead back to the start", async ({
  page,
}) => {
  await page.goto("/oauth/callback?error=email_in_use");
  await expect(
    page.getByText(
      "이미 가입된 이메일이에요. 처음 가입한 방법으로 로그인해 주세요",
      { exact: true },
    ),
  ).toBeVisible();
  await page.goto("/oauth/callback?error=cancelled");
  await expect(
    page.getByText("로그인을 취소했어요", { exact: true }),
  ).toBeVisible();
  // A code the server never issued is rejected even with a verifier present.
  await page.evaluate(() =>
    sessionStorage.setItem("flexable.service.oauth.verifier", "a".repeat(43)),
  );
  await page.goto("/oauth/callback?code=unknown-code");
  await expect(
    page.getByText("로그인하지 못했어요. 다시 시도해 주세요", { exact: true }),
  ).toBeVisible();
  expect(await token(page)).toBeNull();
  await page.getByRole("button", { name: "처음으로", exact: true }).click();
  await expect(page).toHaveURL(/8081\/$/);
  await expect(
    page.getByRole("button", { name: "카카오 로그인", exact: true }),
  ).toBeVisible();
});

test("social login reports connection and server problems without opening the login page", async ({
  page,
}) => {
  let opened = false;
  await page.route("**/api/v1/auth/oauth/*/start**", (route) => {
    opened = true;
    return route.abort();
  });
  await page.route("**/api/v1/auth/oauth/providers", (route) =>
    route.request().method() === "GET"
      ? route.abort("failed")
      : route.continue(),
  );
  await page.goto("/");
  const kakao = page.getByRole("button", {
    name: "카카오 로그인",
    exact: true,
  });
  await kakao.click();
  await expect(
    page.getByText("연결이 불안정해요. 연결 후 다시 시도해 주세요", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(kakao).toBeEnabled();
  await page.unroute("**/api/v1/auth/oauth/providers");
  await page.route("**/api/v1/auth/oauth/providers", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const response = await route.fetch();
    await route.fulfill({
      response,
      status: 500,
      json: { code: "INTERNAL_ERROR", message: "일시적인 오류가 발생했어요" },
    });
  });
  await page
    .getByRole("button", { name: "Google 계정으로 로그인", exact: true })
    .click();
  await expect(
    page.getByText("불러오지 못했어요. 잠시 후 다시 시도해 주세요", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(page).toHaveURL(/8081\/$/);
  expect(opened).toBe(false);
});

// The account is a real email account; /me is mocked to look like a Kakao account without a password.
test("a kakao account without a password sees its login method and deletes with the confirm word", async ({
  page,
}) => {
  const signed = await page.request.post(`${apiBase}/auth/signup`, {
    data: { email: email(), password, agreeTerms: true, agreePrivacy: true },
  });
  expect(signed.ok()).toBeTruthy();
  const auth = await signed.json();
  const budget = await page.request.put(`${apiBase}/budget/settings`, {
    headers: { Authorization: `Bearer ${auth.accessToken}` },
    data: {
      balance: 1000000,
      payday: 25,
      incomeAmount: 0,
      cardUnpaid: 0,
      fixedExpenses: [],
      protectedItems: [],
    },
  });
  expect(budget.ok()).toBeTruthy();
  let deleteBody: unknown;
  await page.route("**/api/v1/me", async (route) => {
    const method = route.request().method();
    if (method === "GET") {
      const response = await route.fetch();
      return route.fulfill({
        response,
        json: {
          ...(await response.json()),
          email: null,
          provider: "kakao",
          hasPassword: false,
        },
      });
    }
    if (method === "DELETE") {
      // The real account has a password, so answer for the server instead of deleting it.
      deleteBody = route.request().postDataJSON();
      return route.fulfill({
        status: 204,
        headers: { "Access-Control-Allow-Origin": "http://localhost:8081" },
      });
    }
    return route.continue();
  });
  await page.goto("/privacy");
  await page.evaluate(
    (value) => localStorage.setItem("flexable.service.token", value),
    auth.accessToken,
  );
  await page.goto("/my");
  await expect(
    page.getByText("카카오 계정으로 로그인 중", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "계정 삭제", exact: true }).click();
  await expect(
    page.getByRole("textbox", { name: "삭제 확인용 비밀번호", exact: true }),
  ).toHaveCount(0);
  const confirm = page.getByRole("textbox", {
    name: "확인을 위해 '탈퇴'를 입력해 주세요",
    exact: true,
  });
  await expect(confirm).toBeVisible();
  const remove = page.getByRole("button", { name: "계정 삭제", exact: true });
  await expect(remove).toBeDisabled();
  await confirm.fill("탈퇴");
  await remove.click();
  await page.getByRole("button", { name: "영구 삭제", exact: true }).click();
  await expect(page).toHaveURL(/8081\/$/);
  expect(deleteBody).toEqual({ confirm: "탈퇴" });
  expect(await token(page)).toBeNull();
});
