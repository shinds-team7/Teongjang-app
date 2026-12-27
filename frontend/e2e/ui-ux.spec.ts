import { expect, test } from "@playwright/test";

// 고정된 Date.now()에서도 JS 시트 애니메이션이 멈추지 않게 한다.
test.use({ reducedMotion: "reduce" });

import { category, session, todayAnswer } from "./ui-ux-fixtures";

test("rank follows current points while prior unlocks stay visible", async ({ page }) => {
  await session(page);
  await page.route("**/api/v1/budget/today*", route =>
    route.fulfill({ json: { ...todayAnswer(), characterPoints: 125 } }));
  await page.route("**/api/v1/outfits", route => route.fulfill({ json: { peakLevel: 3, items: [] } }));
  await page.goto("/home");
  await expect(page.getByTestId("level-cat")).toHaveCount(0);
  const input = page.getByLabel("한 줄 입력", { exact: true });
  const hero = page.getByLabel("오늘 예산 카드", { exact: true });
  await expect(input).toBeVisible();
  expect((await input.boundingBox())!.y).toBeLessThan((await hero.boundingBox())!.y);
  await expect(hero.getByText("다음 수입일까지")).toBeVisible();
  await page.getByRole("button", { name: "농부 등급, 등급 안내 열기" }).click();
  await expect(page.getByLabel("농부, 100~199점, 현재 등급")).toBeVisible();
  await expect(page.getByLabel("상인, 200~299점, 달성")).toBeVisible();
  await expect(page.getByLabel("기사, 300~399점, 잠김")).toBeVisible();
});

test("home help, weekly expenses and seed history use recorded data", async ({
  page,
}) => {
  await session(page);
  await page.goto("/home");
  await page.getByRole("button", { name: /등급 안내 열기/ }).click();
  const dialog = page.getByRole("dialog");
  for (const label of ["하루 예산을 넘기면", "하루 예산을 지키면", "-100", "-50", "0", "+50", "+100"]) {
    await expect(dialog.getByText(label, { exact: true })).toBeVisible();
  }
  await expect(dialog.getByText(/마일스톤|잠시 쉬어요|점수는 이렇게/)).toHaveCount(0);
  await page.screenshot({
    path: test.info().outputPath("level-milestones.png"),
    animations: "disabled",
  });
  await page.getByRole("button", { name: "닫기", exact: true }).last().click();
  await page
    .getByRole("button", { name: "이번 주 일별 지출 내역 보기" })
    .click();
  await expect(
    page.getByRole("heading", { name: "이번 주 평일 지출 내역" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "점심, 12,000원, 상세 보기" }),
  ).toBeVisible();
  await expect(page.getByText("월세", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "닫기", exact: true }).last().click();
  const history = page.getByRole("button", { name: "저축 기록 보기" });
  await history.scrollIntoViewIfNeeded();
  await history.click();
  await expect(
    page.getByRole("heading", { name: "저축 기록" }),
  ).toBeVisible();
  await expect(
    page.getByText("2026-09-24까지 · 매달 저축할 돈", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "닫기", exact: true }).last().click();
  await page
    .getByRole("button", { name: "계산 근거 보기" })
    .scrollIntoViewIfNeeded();
  await expect(page.getByLabel("오늘 예산 카드", { exact: true })).not.toContainText("오늘 예산을 넘었어요");
  await page.getByRole("button", { name: "계산 근거 보기" }).click();
  await expect(page.getByText("오늘 예산의 계산 근거", { exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/home$/);
});

test("analysis resets to current month after navigating away and chart selects each category", async ({
  page,
}) => {
  await session(page);
  await page.goto("/analysis");
  await page.getByRole("tab", { name: "이번 달", exact: true }).click();
  await expect(page.getByText("2026년 10월", { exact: true })).toBeVisible();
  // Click the actual SVG paths: both slices must work, including the earlier slice beneath the later one.
  const chartLocator = page
    .locator('path[aria-label="식비, 12,000원, 1건"]')
    .locator("xpath=..");
  const chart = await chartLocator.boundingBox();
  if (!chart) throw new Error("Chart is missing");
  await page.mouse.click(
    chart.x + chart.width * 0.905,
    chart.y + chart.height / 2,
  );
  await expect(page.getByText("1건 · 60%", { exact: true })).toBeVisible();
  const moved = await chartLocator.boundingBox();
  if (!moved) throw new Error("Chart is missing");
  // 선택 상세가 차트를 밀거나 줄이지 않는다
  expect(moved).toEqual(chart);
  await page.mouse.click(
    moved.x + moved.width * 0.116,
    moved.y + moved.height * 0.374,
  );
  await expect(page.getByText("1건 · 40%", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "다음 달", exact: true }).click();
  await expect(page.getByText("2026년 11월", { exact: true })).toBeVisible();
  await expect(page.getByText("1건 · 40%", { exact: true })).toHaveCount(0);
  await page.getByRole("tab", { name: "마이", exact: true }).click();
  await expect(
    page.getByRole("radio", { name: "기본 홈", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("tab", { name: "분석", exact: true }).click();
  // 다시 들어오면 기본인 이번 달로 돌아온다.
  await expect(page.getByText("2026년 10월", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("tab", { name: "이번 달", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
});

test("analysis income and expense bars share one scale on narrow and wide phones", async ({ page }) => {
  await session(page);
  let incomeTotal = 0, expenseTotal = 0;
  await page.route("**/api/v1/analysis/summary?*", (route) => {
    const url = new URL(route.request().url());
    const food = Math.round(expenseTotal * 0.6);
    return route.fulfill({ json: {
      from: url.searchParams.get("from"), to: url.searchParams.get("to"),
      incomeTotal, expenseTotal, expenseCount: expenseTotal ? 2 : 0, byDay: [],
      byCategory: expenseTotal ? [
        { categoryId: 1, name: "식비", icon: "restaurant", color: "#0046FF", amount: food, count: 1, ratio: 0.6 },
        { categoryId: 2, name: "교통", icon: "bus", color: "#0B8A5B", amount: expenseTotal - food, count: 1, ratio: 0.4 },
      ] : [],
    } });
  });
  const width = async (id: string) => (await page.getByTestId(id).boundingBox())?.width ?? 0;
  for (const viewport of [320, 390]) {
    await page.setViewportSize({ width: viewport, height: 844 });
    for (const [name, income, expense] of [
      ["empty", 0, 0],
      ["no-income", 0, 1234567],
      ["no-expense", 2500000, 0],
      ["over", 2500000, 3750000],
      ["equal", 3000000, 3000000],
      ["hundred-millions", 123456789, 987654321],
    ] as const) {
      incomeTotal = income;
      expenseTotal = expense;
      await page.goto("/analysis");
      const incomeRow = page.getByLabel(`수입 ${income.toLocaleString("ko-KR")}원`, { exact: true });
      const expenseRow = page.getByLabel(`지출 ${expense.toLocaleString("ko-KR")}원`, { exact: true });
      await expect(incomeRow).toBeVisible();
      await expect(expenseRow).toBeVisible();
      expect((await incomeRow.boundingBox())!.y).toBeLessThan((await expenseRow.boundingBox())!.y);
      await expect(page.getByText("사용 금액", { exact: true })).toHaveCount(0);
      const track = await width("수입-track");
      expect(track).toBe(viewport - 72);
      expect(await width("지출-track")).toBe(track);
      const max = Math.max(income, expense, 1);
      expect(Math.abs(await width("수입-bar") - track * income / max)).toBeLessThan(1);
      expect(Math.abs(await width("지출-bar") - track * expense / max)).toBeLessThan(1);
      if (expense) {
        const chart = page.locator('path[aria-label^="식비, "]').locator("xpath=..");
        const before = (await chart.boundingBox())!;
        expect(before.width).toBe(track);
        await page.mouse.click(before.x + before.width * 0.905, before.y + before.height / 2);
        await expect(page.getByText("1건 · 60%", { exact: true })).toBeVisible();
        expect(await chart.boundingBox()).toEqual(before);
      }
      await page.screenshot({
        path: test.info().outputPath(`analysis-${viewport}-${name}.png`),
        animations: "disabled",
      });
    }
  }
});

test("analysis keeps its cards while the next month loads", async ({ page }) => {
  await session(page);
  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/api/v1/analysis/summary?*", async (route) => {
    if (new URL(route.request().url()).searchParams.get("from") === "2026-11-01")
      await Promise.race([held, new Promise((resolve) => setTimeout(resolve, 5000))]);
    await route.fallback();
  });
  await page.goto("/analysis");
  await expect(page.getByText("카테고리별 사용 현황", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "다음 달", exact: true }).click();
  await expect(page.getByText("2026년 11월", { exact: true })).toBeVisible();
  await expect(page.getByText("카테고리별 사용 현황", { exact: true })).toBeVisible();
  release();
  await expect(page.getByText("2026년 11월", { exact: true })).toBeVisible();
});

test("only tapped notifications lose their highlight, including after re-entry and reload", async ({
  page,
}) => {
  await session(page);
  await page.goto("/notifications");
  const unread = page.getByRole("button", { name: /^새 알림/ });
  await expect(unread).toHaveCount(3);
  // Merely leaving and re-entering the list never acknowledges anything.
  await page.getByRole("button", { name: "뒤로 가기", exact: true }).click();
  const bell = page.getByRole("button", {
    name: "알림함, 새 알림 있음",
    exact: true,
  });
  await expect(bell).toBeVisible();
  await bell.click();
  await expect(unread).toHaveCount(3);
  // Open the newest notification first: older ones must stay unread.
  await page
    .getByRole("button", { name: /^새 알림, 오늘 예산을 넘었어요/ })
    .click();
  await expect(page).toHaveURL(/\/home$/);
  await bell.click();
  await expect(unread).toHaveCount(2);
  const item = page.getByRole("button", { name: /새 알림, \+3 코인 모으기/ });
  await expect(item).toBeVisible();
  await item.click();
  await expect(page).toHaveURL(/\/coins\/history$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/notifications$/);
  await expect(unread).toHaveCount(1);
  const read = page.getByRole("button", { name: /^\+3 코인 모으기/ });
  await expect(read).toBeVisible();
  const remaining = page.getByRole("button", {
    name: /^새 알림, 고정지출을 기록했어요/,
  });
  await expect(remaining).toBeVisible();
  await page.reload();
  await expect(unread).toHaveCount(1);
  await expect(read).toBeVisible();
  await remaining.click();
  await expect(page).toHaveURL(/\/transactions\/2$/);
  await page.goBack();
  await expect(unread).toHaveCount(0);
  await page.getByRole("button", { name: "뒤로 가기", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "알림함", exact: true }),
  ).toBeVisible();
});

test("calendar branches into future planning and past records with the selected date", async ({
  page,
}) => {
  await session(page);
  await page.goto("/transactions");
  await page.getByRole("button", { name: "10월 30일", exact: true }).click();
  await expect(page).toHaveURL(/\/scheduled-expenses\?date=2026-10-30$/);
  await expect(page.getByLabel("예정 날짜", { exact: true })).toHaveValue(
    "2026-10-30",
  );
  await page.goBack();
  await page.getByRole("button", { name: /^10월 28일,/ }).click();
  await expect(page.getByText("2026-10-28 내역", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "+ 이 날짜에 기록", exact: true }).click();
  await expect(page).toHaveURL(/\/transactions\/new\?date=2026-10-28$/);
  await expect(page.getByLabel("날짜", { exact: true })).toHaveValue(
    "2026-10-28",
  );
  const input = page.getByLabel("금액", { exact: true });
  const fonts = await input.evaluate((el) => ({
    input: getComputedStyle(el).fontFamily,
    placeholder: getComputedStyle(el, "::placeholder").fontFamily,
  }));
  expect(fonts.input).toContain("Pretendard");
  expect(fonts.placeholder).toBe(fonts.input);
});

test("calendar shows full amounts with income above expense, and the month title opens a month list", async ({
  page,
}) => {
  await session(page);
  await page.goto("/transactions");
  const day = page.getByRole("button", { name: "10월 28일, 지출 312,000원", exact: true });
  await expect(day.getByText("-312,000", { exact: true })).toBeVisible();
  await page
    .getByRole("button", { name: "2026년 10월, 월 선택하기", exact: true })
    .click();
  await expect(page.getByText("월 선택하기", { exact: true })).toBeVisible();
  const current = page.getByRole("button", { name: "2026년 10월", exact: true });
  const previous = page.getByRole("button", { name: "2026년 9월", exact: true });
  await expect(current).toBeVisible();
  await expect(previous).toBeVisible();
  // 이번 달이 맨 위, 바로 아래가 지난 달. 시트가 올라오는 중에는 위치가 비어 있을 수 있어 자리 잡을 때까지 다시 잰다
  await expect
    .poll(async () => {
      const [a, b] = [await current.boundingBox(), await previous.boundingBox()];
      return !!a && !!b && a.y < b.y;
    })
    .toBe(true);
  await previous.click();
  await expect(page.getByText("월 선택하기", { exact: true })).toHaveCount(0);
  await expect(page.getByText("2026년 9월", { exact: true })).toBeVisible();
});

test("changing months keeps the transaction card visible and filters swipe", async ({ page }) => {
  await session(page);
  let release!: () => void;
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/api/v1/transactions?*", async (route) => {
    if (new URL(route.request().url()).searchParams.get("from") === "2026-11-01")
      await Promise.race([held, new Promise((resolve) => setTimeout(resolve, 5000))]);
    await route.fallback();
  });
  await page.goto("/transactions");
  await expect(page.getByRole("button", { name: /점심, 12,000원, 상세 보기/ })).toBeVisible();
  await page.getByRole("button", { name: "다음 달", exact: true }).click();
  await expect(page.getByText("2026년 11월", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /점심, 12,000원, 상세 보기/ })).toBeVisible();
  await expect(page.getByTestId("transaction-page-ALL").getByText("거래내역이 없어요", { exact: true })).toHaveCount(0);
  release();
  await expect(page.getByTestId("transaction-page-ALL").getByText("거래내역이 없어요", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "이전 달", exact: true }).click();
  await expect(page.getByRole("button", { name: /점심, 12,000원, 상세 보기/ })).toBeVisible();
  const pager = page.getByLabel("거래 종류별 목록");
  const box = await pager.boundingBox();
  if (!box) throw new Error("Transaction pager is missing");
  await page.mouse.move(box.x + box.width * 0.8, box.y + 40);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.2, box.y + 40, { steps: 12 });
  await page.mouse.up();
  await expect(page.getByRole("tab", { name: "지출", exact: true })).toHaveAttribute("aria-selected", "true");
});

test("a long history goes back to the top with the floating button or by tapping 내역 again", async ({ page }) => {
  await session(page);
  // 한 달 동안 매일 두 건씩: 목록이 화면 몇 개 높이가 되게 한다
  const items = Array.from({ length: 56 }, (_, i) => {
    const day = String(28 - Math.floor(i / 2)).padStart(2, "0");
    return {
      id: 100 + i,
      type: "EXPENSE",
      amount: 1000 + i,
      categoryId: 1,
      category,
      title: `긴 내역 ${i + 1}`,
      memo: null,
      occurredAt: `2026-10-${day}T12:00:00+09:00`,
      createdAt: `2026-10-${day}T12:00:00+09:00`,
      fromFixed: false,
    };
  });
  await page.route("**/api/v1/transactions?*", (route) =>
    new URL(route.request().url()).searchParams.get("from") === "2026-10-01"
      ? route.fulfill({ json: { items } })
      : route.fallback(),
  );
  await page.goto("/transactions");
  const screen = page.getByLabel("내역 내용", { exact: true });
  const top = page.getByRole("button", { name: "맨 위로", exact: true });
  const scrollTop = () => screen.evaluate((el) => el.scrollTop);
  await expect(page.getByRole("button", { name: /긴 내역 56, / })).toHaveCount(1);
  await expect(top).toHaveCount(0);

  // 맨 아래까지 내리면 버튼이 뜨고, 버튼이 마지막 거래 줄·탭 바·+ 버튼을 가리지 않는다
  await screen.evaluate((el) => (el.scrollTop = el.scrollHeight));
  await expect(top).toBeVisible();
  const button = (await top.boundingBox())!;
  const covered = async (name: string | RegExp, role: "button" | "tab" = "button") => {
    const box = (await page.getByRole(role, { name }).first().boundingBox())!;
    return button.y < box.y + box.height && box.y < button.y + button.height &&
      button.x < box.x + box.width && box.x < button.x + button.width;
  };
  expect(await covered(/긴 내역 56, /)).toBe(false);
  expect(await covered("내역", "tab")).toBe(false);
  expect(await covered("마이", "tab")).toBe(false);
  expect(await covered("거래 추가")).toBe(false);
  expect(await covered("CSV 가져오기·내보내기")).toBe(false);
  await top.click();
  await expect.poll(scrollTop).toBe(0);
  await expect(top).toHaveCount(0);

  // 내역을 보고 있을 때 [내역] 탭을 다시 누르면 맨 위로 간다
  await screen.evaluate((el) => (el.scrollTop = el.scrollHeight));
  await expect(top).toBeVisible();
  await page.getByRole("tab", { name: "내역", exact: true }).click();
  await expect.poll(scrollTop).toBe(0);
  await expect(page).toHaveURL(/\/transactions$/);
  await expect(top).toHaveCount(0);
});

test("FAQ toggles and collect dot clears after collection", async ({
  page,
}) => {
  await session(page);
  await page.goto("/support");
  const question = page.getByRole("button", {
    name: "잔액이 실제와 달라요",
    exact: true,
  });
  await expect(question).toHaveAttribute("aria-expanded", "false");
  await question.click();
  await expect(page.getByText(/^표시된 금액은 입력한 잔액/)).toBeVisible();
  await question.click();
  await expect(page.getByText(/^표시된 금액은 입력한 잔액/)).toHaveCount(0);
  await page.goto("/coins/history");
  await expect(
    page.getByLabel("모을 코인 있음", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "모으기 +3", exact: true }).click();
  await expect(page.getByLabel("모을 코인 있음", { exact: true })).toHaveCount(
    0,
  );
});
