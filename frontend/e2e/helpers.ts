import { expect, type Page } from "@playwright/test";

/**
 * Lets a test answer the app's requests with page.route("**\/api/v1/...") fixtures.
 * The web app reads globalThis.__flexableE2EApi (src/service/api/client.ts); this forwards each request to a
 * same-origin /api/v1 URL that the test's routes fulfil. Without it the app uses the real on-device ledger.
 */
export async function routeApi(page: Page) {
  await page.addInitScript(() => {
    (globalThis as { __flexableE2EApi?: unknown }).__flexableE2EApi = async (
      path: string,
      req: { method: string; body?: unknown; key?: string },
    ) => {
      const r = await fetch("/api/v1" + path, {
        method: req.method,
        headers: {
          "Content-Type": "application/json",
          ...(req.key ? { "Idempotency-Key": req.key } : {}),
        },
        body: req.body === undefined ? undefined : JSON.stringify(req.body),
      });
      const text = await r.text();
      let body: unknown;
      try {
        body = text ? JSON.parse(text) : undefined;
      } catch {
        body = { code: "NOT_FOUND", message: "고정 응답이 없어요: " + path };
        return { status: 404, body };
      }
      return { status: r.status, body };
    };
  });
}

/** A fresh device: the start screen, then 시작하기 into the first onboarding step. */
export async function start(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "고정지출·저축까지 설정하기", exact: true }).click();
  await expect(page).toHaveURL(/\/onboarding\/balance$/);
}

/** Rows the web app keeps in localStorage (src/local/persist.web.ts), for checking what was saved. */
export async function rows<T = Record<string, unknown>>(page: Page, col: string): Promise<T[]> {
  return page.evaluate((c) => {
    const out: unknown[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)!;
      if (key.startsWith("flexable.ledger3:" + c + "\u0000")) out.push(JSON.parse(localStorage.getItem(key)!));
    }
    return out;
  }, col) as Promise<T[]>;
}

/** The first home after onboarding shows the start gift once, then the home guide. */
export async function closeGift(page: Page) {
  await expect(page.getByRole("heading", { name: "시작 선물 500코인" })).toBeVisible();
  await page.getByRole("button", { name: "확인", exact: true }).click();
  const guide = page.getByRole("heading", { name: "+ 버튼으로 거래를 기록해요", exact: true });
  await expect(guide).toBeVisible();
  await page.getByRole("button", { name: "건너뛰기", exact: true }).click();
  await expect(guide).toHaveCount(0);
}

/** Minimal onboarding: balance, payday 25 with income, no fixed costs, no savings. Ends on the home. */
export async function onboard(page: Page, { balance = "1000000", income = "2400000" } = {}) {
  await start(page);
  await page.getByLabel("생활비 잔액 (원)", { exact: true }).fill(balance);
  await page.getByRole("button", { name: "다음", exact: true }).click();
  await page.getByRole("button", { name: /^수입일 선택, / }).click();
  await page.getByRole("button", { name: "25일", exact: true }).click();
  await page.getByRole("button", { name: "25일로 정하기", exact: true }).click();
  await page.getByLabel("예정 수입액 (원)", { exact: true }).fill(income);
  await page.getByRole("button", { name: "다음", exact: true }).click();
  await page.getByRole("button", { name: "다음", exact: true }).click();
  await page.getByRole("button", { name: "완료", exact: true }).click();
  await expect(page).toHaveURL(/\/onboarding\/(protect|done)$/);
  if (/protect$/.test(page.url())) await page.getByRole("button", { name: "완료", exact: true }).click();
  await expect(page).toHaveURL(/\/onboarding\/done$/);
  await page.getByRole("button", { name: "홈으로", exact: true }).click();
  await expect(page).toHaveURL(/\/home$/);
}
