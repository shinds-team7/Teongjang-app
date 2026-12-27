import { test, expect, type Page } from "@playwright/test";
import { closeGift, onboard } from "./helpers";
import { session } from "./ui-ux-fixtures";

type Entry = [date: string, categoryId: number, amount: number, type?: "INCOME"];
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

/** Replaces the recorded transactions and saved daily budgets, then opens the report. */
async function openReport(page: Page, entries: Entry[], budgets: [string, number][] = []) {
  await page.evaluate(({ entries, budgets }) => {
    const prefix = "flexable.ledger3:";
    for (const key of Object.keys(localStorage))
      if (key.startsWith(prefix + "transactions\u0000") || (budgets.length && key.startsWith(prefix + "dailyBudgets\u0000")))
        localStorage.removeItem(key);
    entries.forEach(([date, categoryId, amount, type], i) => {
      const at = Date.parse(date + "T12:00:00+09:00");
      localStorage.setItem(`${prefix}transactions\u0000${9000 + i}`, JSON.stringify({
        id: 9000 + i, categoryId, type: type ?? "EXPENSE", amount, title: "기록", memo: null,
        occurredAt: at, createdAt: at, updatedAt: at, idempotencyKey: null, fromFixed: false }));
    });
    for (const [date, dailyBudget] of budgets)
      localStorage.setItem(`${prefix}dailyBudgets\u0000${date}`, JSON.stringify({ date, dailyBudget }));
  }, { entries, budgets });
  await page.goto("/analysis");
  await page.getByRole("button", { name: /리포트$/ }).click();
  const report = page.getByRole("dialog");
  await expect(report.getByText("수입과 지출", { exact: true })).toBeVisible();
  return report;
}

async function shoot(page: Page, name: string) {
  const list = page.getByRole("dialog").getByText("거래내역 보기", { exact: true });
  await page.waitForTimeout(400); // sheet animation
  await page.screenshot({ path: test.info().outputPath(`${name}-top.png`) });
  await list.scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath(`${name}-bottom.png`) });
}

/** No text or bar in the report leaves the sheet sideways. */
async function expectNoOverflow(page: Page) {
  const wide = await page.getByRole("dialog").evaluate((dialog) => [...dialog.querySelectorAll("*")]
    .filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && (r.right > innerWidth + 0.5 || r.left < -0.5 || (el.childElementCount === 0 && el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== "inline")); })
    .map((el) => el.textContent));
  expect(wide).toEqual([]);
}

test.describe("예산을 설정한 사용자", () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.install({ time: new Date("2026-12-15T12:00:00+09:00") });
    await onboard(page);
    await closeGift(page);
  });

  test("지출 감소: 핵심 변화·요인·구성·요일·예산 기록을 같은 집계로 보여 준다", async ({ page }) => {
    const report = await openReport(page, [
      ["2026-11-03", 1, 150000], ["2026-11-08", 2, 30000], ["2026-11-12", 3, 20000],
      ["2026-11-20", 1, 900000], // after the compared days of last month
      ["2026-12-02", 1, 50000], ["2026-12-05", 2, 30000], ["2026-12-08", 3, 20000], ["2026-12-12", 4, 20000],
      ["2026-12-10", 13, 2500000, "INCOME"],
    ], [["2026-12-04", 25000]]);
    await expect(report.getByText("지난달 같은 기간보다 8만원 덜 썼어요")).toBeVisible();
    await expect(report.getByText("40% 감소", { exact: true })).toBeVisible();
    const [now, before] = await report.getByTestId("report-compare-bar").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().width));
    expect(now / before).toBeCloseTo(0.6, 1);
    await expect(report.getByText("식비 지출이 100,000원 줄었어요")).toBeVisible();
    await expect(report.getByText("150,000원 → 50,000원")).toBeVisible();
    await expect(report.getByText("+2,380,000원", { exact: true })).toBeVisible();
    await expect(report.getByText("8,000원", { exact: true })).toBeVisible();
    await expect(report.getByText("30,000원", { exact: true })).toBeVisible();
    await expect(report.getByLabel("1위 식비 50,000원 41%", { exact: true })).toBeVisible();
    await expect(report.getByText("그 외 1개 분류", { exact: true })).toBeVisible();
    await expect(report.getByLabel(/, 가장 큰 요일$/)).toHaveCount(2); // Wednesday and Saturday tie
    await expect(report.getByLabel("예산 이내 3일, 초과 1일, 기록 없음 10일, 예산 설정 전 1일", { exact: true })).toBeVisible();
    await expect(report.getByText("예산을 판정한 4일 중 3일 지켰어요", { exact: true })).toBeVisible();
    await expect(report.getByLabel("예산 준수율 75%")).toBeVisible();
    await expect(report.getByText("등급 점수 변화", { exact: true })).toBeVisible();
    // No on-device model here: the report is complete without the AI button.
    await expect(button(page, "AI 메이트로 지출 변화 보기")).toHaveCount(0);
    await expectNoOverflow(page);
    await shoot(page, "decrease-390");
  });

  test("이전 0원·수입만·무기록·수입일 전환을 구분한다", async ({ page }) => {
    let report = await openReport(page, [["2026-12-02", 1, 12000]]);
    await expect(report.getByText("지난달 같은 기간보다 12,000원 더 썼어요")).toBeVisible();
    await expect(report.getByText(/% (증가|감소)/)).toHaveCount(0);
    await report.getByText("수입일부터", { exact: true }).click();
    await expect(report.getByText(/^직전 \d+일/)).not.toHaveCount(0);
    await expect(report.getByText(/지난달 같은 기간/)).toHaveCount(0);

    report = await openReport(page, [["2026-12-10", 13, 2500000, "INCOME"]]);
    await expect(report.getByText("두 기간 모두 기록한 지출이 없어요")).toBeVisible();
    await expect(report.getByText("+2,500,000원", { exact: true })).toBeVisible();
    await expect(report.getByText("건당 평균 지출")).toHaveCount(0);
    await expect(report.getByText("요일별 지출 합계")).toHaveCount(0);

    report = await openReport(page, []);
    await expect(report.getByText("두 기간 모두 기록한 지출이 없어요")).toBeVisible();
    await expect(report.getByText("기록한 지출이 없어요", { exact: true })).toBeVisible();
    await expect(report.getByText(/예산을 판정한/)).toHaveCount(0);
    await shoot(page, "empty-390");
  });

  for (const width of [320, 390]) {
    test(`긴 금액과 지출 증가가 ${width}px 화면을 넘지 않는다`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      const report = await openReport(page, [
        ["2026-11-03", 1, 123456789], ["2026-12-02", 1, 98765432109], ["2026-12-05", 2, 87654321098],
        ["2026-12-08", 3, 7654321098], ["2026-12-09", 4, 1], ["2026-12-10", 13, 199999999999, "INCOME"],
      ], [["2026-12-01", 25000]]);
      await expect(report.getByText("지난달 같은 기간보다 193,950,617,517원 더 썼어요")).toBeVisible();
      await expect(report.getByText(/% 증가$/)).toBeVisible();
      await expectNoOverflow(page);
      await shoot(page, `large-${width}`);
    });
  }
});

test("예산 없이 시작한 사용자에게는 예산·등급 지표가 없다", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-15T12:00:00+09:00") });
  await page.goto("/");
  await button(page, "바로 기록하기").click();
  await expect(page).toHaveURL(/\/transactions$/);
  const report = await openReport(page, [["2026-11-02", 1, 10000], ["2026-12-02", 1, 25000]]);
  await expect(report.getByText("지난달 같은 기간보다 15,000원 더 썼어요")).toBeVisible();
  await expect(report.getByText("150% 증가", { exact: true })).toBeVisible();
  await expect(report.getByLabel("기록한 날 1일, 기록 없음 14일", { exact: true })).toBeVisible();
  await expect(report.getByText(/예산|등급|새로 모은 돈/)).toHaveCount(0);
  await shoot(page, "no-budget-390");
});

test("이전 기간을 읽는 중이거나 실패하면 다른 기간의 비교를 보이지 않는다", async ({ page }) => {
  await session(page);
  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  let calls = 0;
  await page.route("**/api/v1/analysis/summary?*", async (route) => {
    if (new URL(route.request().url()).searchParams.get("from") !== "2026-10-22") return route.fallback();
    if (++calls > 1) return route.fallback();
    await held;
    return route.fulfill({ status: 500, json: { code: "INTERNAL", message: "오류" } });
  });
  await page.goto("/analysis");
  await button(page, "이번 달·수입일 리포트").click();
  const report = page.getByRole("dialog");
  await expect(report.getByText("지난달 같은 기간과 똑같이 썼어요")).toBeVisible();
  await report.getByText("수입일부터", { exact: true }).click();
  await expect(report.getByText("2026-10-26 ~ 2026-10-29", { exact: true })).toBeVisible();
  await expect(report.getByText("지난 기간과 비교하고 있어요")).toBeVisible();
  await expect(report.getByTestId("report-compare-bar")).toHaveCount(0);
  await expect(report.getByText(/지난달 같은 기간/)).toHaveCount(0);
  release();
  await expect(report.getByText("이번 기간에 20,000원 썼어요")).toBeVisible();
  await expect(report.getByTestId("report-compare-bar")).toHaveCount(0);
  await report.getByRole("button", { name: "다시 시도" }).click();
  await expect(report.getByText("직전 4일과 똑같이 썼어요")).toBeVisible();
  await expect(report.getByTestId("report-compare-bar")).toHaveCount(2);
});
