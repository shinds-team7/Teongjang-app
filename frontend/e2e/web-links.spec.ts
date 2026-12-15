import { expect, test, type Page } from "@playwright/test";

// UI contract tests: no real account, service key, or web backend is needed.
async function session(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("flexable.service.token", "web-link-ui-test");
  });
  await page.route("**/api/v1/me", (route) =>
    route.fulfill({
      json: {
        id: 1,
        email: "ui@example.com",
        provider: "email",
        onboarded: true,
        createdAt: "2026-10-20T00:00:00+09:00",
      },
    }),
  );
  // My page and the header also check coins, referrals, budget, transactions and server extensions.
  // Answer like a server without them so the fake token never reaches the real API (a 401 would log out).
  await page.route(
    /\/api\/v1\/(coins|referrals|transactions|budget|scheduled-expenses)/,
    (route) => route.fulfill({ status: 404, json: { code: "NOT_FOUND" } }),
  );
}

test("3.0 removes link creation and keeps the old bookmark read-only", async ({ page }) => {
  await session(page);
  const requests: string[] = [];
  await page.route("**/api/v1/me/web-link**", route => {
    requests.push(route.request().url());
    return route.abort();
  });
  await page.goto("/my");
  await expect(page.getByText("예산 설정 바꾸기", { exact: true })).toBeVisible();
  await expect(page.getByText("웹사이트 연동", { exact: true })).toHaveCount(0);
  await page.goto("/web-links");
  await expect(page.getByText("이 버전에서는 웹사이트 연동을 지원하지 않아요")).toBeVisible();
  await expect(page.getByText("웹 연동 코드 받기")).toHaveCount(0);
  expect(requests).toEqual([]);
});
