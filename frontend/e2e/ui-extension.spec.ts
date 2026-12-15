import { expect, test } from "@playwright/test";
import { session, category } from "./ui-ux-fixtures";
import type { ScheduledExpense } from "../src/service/types";
test.use({ reducedMotion: "reduce" });

test("future expense creation, editing, reload and deletion use the scheduled API", async ({
  page,
}) => {
  await session(page);
  let saved: ScheduledExpense[] = [];
  await page.route("**/api/v1/scheduled-expenses**", async (route) => {
    const method = route.request().method();
    if (method === "POST") {
      const body = route.request().postDataJSON();
      expect(body).toEqual({
        amount: 25000,
        categoryId: 1,
        title: "생일 선물",
        date: "2026-10-30",
      });
      saved = [
        {
          ...body,
          id: 1,
          category,
          createdAt: "2026-10-29T12:00:00+09:00",
          updatedAt: "2026-10-29T12:00:00+09:00",
        },
      ];
      return route.fulfill({ status: 201, json: saved[0] });
    }
    if (method === "PUT") {
      saved = [{ ...saved[0], ...route.request().postDataJSON() }];
      return route.fulfill({ json: saved[0] });
    }
    if (method === "DELETE") {
      saved = [];
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({ json: { items: saved } });
  });
  await page.goto("/transactions");
  await page.getByRole("button", { name: "10월 30일", exact: true }).click();
  // 카테고리는 거래 등록과 같은 아이콘 칸(첫 칸 기본 선택)이고, 여기서 카테고리를 추가하지 않는다
  await expect(
    page.getByRole("radio", { name: "식비", exact: true }),
  ).toHaveAttribute("aria-checked", "true");
  await expect(
    page.getByRole("button", { name: /카테고리 추가|^\+ 추가$/ }),
  ).toHaveCount(0);
  await page.getByLabel("예정 금액 (원)", { exact: true }).fill("25000");
  await page.getByLabel("예정 지출 내용", { exact: true }).fill("생일 선물");
  await page
    .getByRole("button", { name: "예정 지출 등록", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "생일 선물 수정", exact: true }),
  ).toBeVisible();
  await page.reload();
  // 수정은 등록 화면과 분리된 상세 화면에서, 저장된 금액·내용을 그대로 채워 보여 준다
  await page
    .getByRole("button", { name: "생일 선물 수정", exact: true })
    .click();
  await expect(page).toHaveURL(/\/scheduled-expenses\/1\?date=2026-10-30$/);
  await expect(
    page.getByRole("textbox", { name: "예정 금액 (원)", exact: true }),
  ).toHaveValue("25,000");
  await expect(
    page.getByRole("textbox", { name: "예정 지출 내용", exact: true }),
  ).toHaveValue("생일 선물");
  await expect(
    page.getByRole("button", { name: "예정 지출 등록", exact: true }),
  ).toHaveCount(0);
  // 등록 화면(스택 뒤에 숨어 있음)의 날짜 제목·목록은 상세 화면에 보이지 않는다
  await expect(page.getByText("2026-10-30 지출 예정")).toBeHidden();
  await page
    .getByRole("textbox", { name: "예정 금액 (원)", exact: true })
    .fill("30000");
  await page
    .getByRole("button", { name: "예정 지출 수정", exact: true })
    .click();
  await expect(page).toHaveURL(/\/scheduled-expenses\?date=2026-10-30$/);
  await expect(
    page.getByText("30,000원 · 식비", { exact: true }),
  ).toBeVisible();
  // 등록한 예정은 내역 달력과 목록에 "예정"으로 보이지만 실제 지출 합계에는 들어가지 않는다
  await page.goto("/transactions");
  await expect(
    page.getByRole("button", {
      name: "10월 30일, 예정 지출 30,000원",
      exact: true,
    }),
  ).toBeVisible();
  const plannedRow = page
    .getByRole("button", {
      name: "예정, 생일 선물, 30,000원, 예정 지출 보기",
      exact: true,
    })
    .first();
  await expect(plannedRow).toBeVisible();
  await expect(page.getByText("30,000원", { exact: true })).toHaveCount(0);
  // 내역의 "예정" 줄은 그 예정의 상세 화면으로 간다(새 등록 화면이 아님)
  await plannedRow.click();
  await expect(page).toHaveURL(/\/scheduled-expenses\/1\?date=2026-10-30$/);
  await expect(
    page.getByRole("textbox", { name: "예정 금액 (원)", exact: true }),
  ).toHaveValue("30,000");
  await expect(
    page.getByRole("textbox", { name: "예정 지출 내용", exact: true }),
  ).toHaveValue("생일 선물");
  await page
    .getByRole("button", { name: "예정 지출 삭제", exact: true })
    .click();
  await page.getByRole("button", { name: "삭제", exact: true }).click();
  await expect(page).toHaveURL(/\/transactions$/);
  await expect(plannedRow).toHaveCount(0);
});

test("default categories can move and delete with their saved server order", async ({
  page,
}) => {
  await session(page);
  let categories = [
    category,
    { ...category, id: 2, name: "교통", icon: "bus" },
  ];
  await page.route("**/api/v1/categories**", async (route) => {
    const method = route.request().method();
    if (method === "PUT") {
      const body = route.request().postDataJSON();
      expect(body).toEqual({ type: "EXPENSE", ids: [2, 1] });
      categories = [categories[1], categories[0]];
    }
    if (method === "DELETE") {
      categories = categories.filter((c) => c.id !== 1);
      return route.fulfill({ status: 204 });
    }
    if (method === "PATCH") {
      const body = route.request().postDataJSON();
      categories = categories.map((c) => (c.id === 1 ? { ...c, ...body } : c));
      return route.fulfill({ json: categories.find((c) => c.id === 1) });
    }
    return route.fulfill({ json: categories });
  });
  await page.goto("/categories");
  const handle = page.getByRole("button", {
    name: "식비 순서 변경",
    exact: true,
  });
  const from = await handle.boundingBox();
  const to = await page
    .getByRole("button", { name: "교통 순서 변경", exact: true })
    .boundingBox();
  if (!from || !to) throw new Error("Category drag handles missing");
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, {
    steps: 10,
  });
  await page.mouse.up();
  await expect.poll(() => categories[0].name).toBe("교통");
  await expect(handle).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("button", { name: /순서 변경$/ }).first(),
  ).toHaveAttribute("aria-label", "교통 순서 변경");
  await page.getByRole("button", { name: "식비 수정", exact: true }).click();
  await page
    .getByLabel("카테고리 이름 (20자 이내)", { exact: true })
    .fill("식사");
  await page.getByRole("button", { name: "저장하기", exact: true }).click();
  await expect(page.getByText("식사", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "식사 삭제", exact: true }).click();
  await page.getByRole("button", { name: "삭제", exact: true }).last().click();
  await expect(page.getByText("식사", { exact: true })).toHaveCount(0);
});

test("weekend home detail stops at Friday", async ({ page }) => {
  await session(page, "2026-10-31");
  await page.goto("/home");
  const request = page.waitForRequest((r) =>
    r
      .url()
      .includes("/transactions?from=2026-10-26&to=2026-10-30&type=EXPENSE"),
  );
  await page
    .getByRole("button", { name: "이번 주 일별 지출 내역 보기", exact: true })
    .click();
  await request;
  await expect(page.getByText("2026-10-30", { exact: true })).toBeVisible();
  await expect(
    page.getByText("2026-10-31 · 오늘", { exact: true }),
  ).toHaveCount(0);
});

