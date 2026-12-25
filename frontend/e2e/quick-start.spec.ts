import { test, expect } from "@playwright/test";
import { rows } from "./helpers";

test("record income before setting a budget and keep it through quick setup", async ({ page }) => {
  // Christmas and the weekend move this month's payday to Monday the 28th.
  await page.clock.install({ time: new Date("2026-12-29T12:00:00+09:00") });
  await page.goto("/");
  await page.getByRole("button", { name: "바로 기록하기" }).click();
  await expect(page).toHaveURL(/\/transactions$/);
  await page.goto("/transactions/new");
  await page.getByRole("tab", { name: "수입", exact: true }).click();
  await page.getByLabel("금액", { exact: true }).fill("2500000");
  await page.getByRole("radio", { name: "급여", exact: true }).click();
  await page.getByRole("button", { name: "기록하기", exact: true }).click();
  await expect.poll(async () => (await rows(page, "transactions")).length).toBe(1);
  await page.goto("/");
  await expect(page).toHaveURL(/\/transactions$/);
  await page.goto("/analysis");
  await page.getByRole("button", { name: "이번 달 리포트" }).click();
  await expect(page.getByRole("dialog").getByText("수입 2,500,000원", { exact: true })).toBeVisible();
  const range = await page.getByRole("dialog").getByText(/^\d{4}-\d{2}-\d{2} ~ /).innerText();
  await page.getByRole("button", { name: "거래내역 보기" }).click();
  await expect(page.getByText(range, { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /2,500,000원, 상세 보기/ }).click();
  await expect(page).toHaveURL(/\/transactions\/\d+$/);
  await page.goto("/home");
  await page.getByLabel("지금 쓸 수 있는 생활비").fill("850000");
  await page.getByLabel("매월 수입일").fill("25");
  await page.getByRole("button", { name: "하루 예산 확인하기" }).click();
  await page.getByRole("button", { name: "확인", exact: true }).click({ timeout: 12000 });
  await expect(page.getByRole("button", { name: "계산 근거 보기" })).toBeVisible();
  expect(await rows(page, "transactions")).toMatchObject([{ type: "INCOME", amount: 2500000 }]);
  const hero = page.getByLabel("오늘 예산 카드", { exact: true });
  await expect(hero).toBeVisible();
  await expect(hero).not.toContainText(/오늘 지출|하루 예산|마지막 확인|기준 추정|월 .*일/);
  await page.getByRole("button", { name: "계산 근거 보기" }).click();
  const basis = page.getByRole("dialog").last();
  await expect(basis.getByText("하루 예산", { exact: true })).toBeVisible();
  await expect(basis.getByText("오늘 지출", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "닫기", exact: true }).last().click();
  await page.getByRole("tab", { name: "내역", exact: true }).click();
  await expect(page).toHaveURL(/transactions/);
  await page.goto("/analysis");
  await page.getByRole("button", { name: "이번 달·수입일 리포트" }).click();
  await page.getByText("수입일부터", { exact: true }).click();
  const cycle = page.getByRole("dialog").getByText("2026-12-28 ~ 2026-12-29", { exact: true });
  await expect(cycle).toBeVisible();
  const cycleRange = await cycle.innerText();
  await page.getByRole("button", { name: "거래내역 보기" }).click();
  await expect(page.getByText(cycleRange, { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /2,500,000원, 상세 보기/ })).toBeVisible();
});

test("+ opens the entry screen and asks before throwing away typed input", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "바로 기록하기" }).click();
  await expect(page).toHaveURL(/\/transactions$/);
  // The empty list offers its own way in, besides the + in the tab bar.
  await page.getByRole("button", { name: "거래 기록하기", exact: true }).click();
  await expect(page).toHaveURL(/\/transactions\/new$/);
  await page.getByRole("button", { name: "뒤로 가기" }).click();
  await page.getByRole("button", { name: "거래 추가", exact: true }).click();
  await expect(page).toHaveURL(/\/transactions\/new$/);
  // Nothing typed yet: back leaves without a question.
  await page.getByRole("button", { name: "뒤로 가기" }).click();
  await expect(page).toHaveURL(/\/transactions$/);
  await page.getByRole("button", { name: "거래 추가", exact: true }).click();
  await page.getByLabel("금액", { exact: true }).fill("4500");
  await page.getByRole("button", { name: "뒤로 가기" }).click();
  await expect(page.getByText("입력한 내용을 버릴까요?")).toBeVisible();
  await page.getByRole("button", { name: "취소", exact: true }).click();
  await expect(page.getByLabel("금액", { exact: true })).toHaveValue("4,500");
  await page.getByRole("button", { name: "뒤로 가기" }).click();
  await page.getByRole("button", { name: "나가기", exact: true }).click();
  await expect(page).toHaveURL(/\/transactions$/);
  expect(await rows(page, "transactions")).toHaveLength(0);
  // Without a budget, My offers to start one and hides the budget-only guide.
  await page.getByRole("tab", { name: "마이", exact: true }).click();
  await expect(page.getByRole("button", { name: "예산 설정", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^사용 가이드$/ })).toHaveCount(0);
  await page.getByRole("button", { name: /^예산 설정하기/ }).click();
  await expect(page).toHaveURL(/\/home$/);
  await expect(page.getByLabel("지금 쓸 수 있는 생활비")).toBeVisible();
});
