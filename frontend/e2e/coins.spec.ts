/// <reference types="node" />
import { expect, test, type Page } from "@playwright/test";
import { onboard, rows } from "./helpers";
import { session, todayAnswer } from "./ui-ux-fixtures";

// Coins and costumes against the real on-device ledger (docs/coin-plan.md). The shop lists the costumes
// on sale in production; reserve ones stay hidden.
async function wallet(page: Page) {
  const single = await rows<{ balance?: number; equippedOutfitId?: string | null; passive?: unknown }>(page, "single");
  return single.find((r) => "equippedOutfitId" in r)!;
}
// 새로 가입해 설정을 마친 첫 홈은 가입 선물 안내 뒤에 첫 홈 가이드를 한 번 띄운다.
async function skipGuide(page: Page) {
  const guide = page.getByRole("heading", {
    name: "+ 버튼으로 거래를 기록해요",
    exact: true,
  });
  await expect(guide).toBeVisible();
  await page.getByRole("button", { name: "건너뛰기", exact: true }).click();
  await expect(guide).toHaveCount(0);
}
async function closeReward(
  page: Page,
  title: string,
  amount: number,
  firstHome = true,
) {
  const dialog = page.getByRole("heading", { name: title, exact: true });
  await expect(dialog).toBeVisible();
  if (title.startsWith("시작 선물")) {
    await expect(page.getByText(`+${amount}`, { exact: true })).toHaveCount(0);
    await expect(page.getByText(/앱에서 쓰는 코인/)).toHaveCount(0);
  } else {
    await expect(page.getByText(`+${amount}`, { exact: true })).toBeVisible();
  }
  await page.getByRole("button", { name: "확인", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  if (firstHome) await skipGuide(page);
}
const balance = (page: Page, n: number) =>
  expect(page.getByLabel(`코인 ${n}개`, { exact: true })).toBeVisible();
// Costumes and the ad button live in the shop (tap the character on the home); [모으기] is on the coin history (tap the coin chip).
async function openShop(page: Page) {
  await page.getByRole("button", { name: /상점 열기$/ }).click();
  await expect(page).toHaveURL(/\/customize$/);
}
async function openCoins(page: Page) {
  await page.getByRole("button", { name: /코인 내역 보기$/ }).click();
  await expect(page).toHaveURL(/\/coins\/history$/);
}
const checkedIn = (page: Page) =>
  page.waitForResponse((r) => r.url().endsWith("/api/v1/coins/check-in"));

async function expectVideoPlaying(page: Page) {
  // Hidden routes must release their players instead of retaining a second video.
  await expect(page.locator("video")).toHaveCount(1);
  await expect
    .poll(() =>
      page
        .locator("video")
        .evaluate(
          (v: HTMLVideoElement) =>
            v.readyState >= 2 && !v.paused && v.currentTime > 0.05,
        ),
    )
    .toBe(true);
}

test("start gift, buy and apply a costume, the home shows it", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await onboard(page);

  // First check-in: the gift modal once. The home itself keeps only the costume, no coin row.
  await closeReward(page, "시작 선물 500코인", 500);
  // The default costume plays as a video that fits the 16:9 stage (web <video> must not keep its 1280px size).
  const video = page.locator("video");
  await expect(video).toHaveCount(1);
  expect((await video.boundingBox())!.width).toBeLessThanOrEqual(390);
  const collect = page.getByRole("button", { name: "모으기", exact: true });
  await expect(collect).toHaveCount(0);
  await openShop(page);
  await balance(page, 505);
  await expect(page.getByText(/앱에서만 쓰는 코인/)).toHaveCount(0);
  await expect(page.getByLabel("준비 중인 코스튬, 업데이트 예정")).toHaveCount(2);
  await page.getByRole("tab", { name: "코인 상품" }).click();
  await expect(page.getByText("조선", { exact: true })).toBeVisible();
  const fishing = page.getByRole("button", { name: "냥태공", exact: true });
  await expect(fishing).not.toContainText("냥태공");
  await page.getByRole("button", { name: "다음 코스튬" }).click();
  await expect(page.getByText("냥태공", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "보유 중" }).click();
  await expect(fishing).toHaveCount(0);
  await expect(page.getByLabel("광부냥 미리보기")).toBeVisible();
  await page.getByLabel("코인 505개", { exact: true }).click();
  await expect(collect).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "광고 보고 코인 받기", exact: true }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "닫기", exact: true }).last().click();
  await page.goBack();
  await openCoins(page);
  await expect(collect).toBeDisabled();
  await page.getByRole("button", { name: "뒤로 가기", exact: true }).click();
  await expect(page).toHaveURL(/\/home$/);
  await page.reload();
  await expect(page.getByLabel(/^보유 코인 505개/)).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "시작 선물 500코인" }),
  ).toHaveCount(0);

  // No purchase/equip needed: the default costume must resume after visiting the shop.
  for (let visit = 0; visit < 3; visit++) {
    await expectVideoPlaying(page);
    await openShop(page);
    await expect(
      page.getByLabel("광부냥 미리보기", { exact: true }),
    ).toBeVisible();
    await expectVideoPlaying(page);
    for (const name of ["주식냥이", "잭팟냥", "광부냥"]) {
      await page.getByRole("button", { name, exact: true }).click();
      await expectVideoPlaying(page);
    }
    // The shop is opened from the home, so back returns to it.
    await page.getByRole("button", { name: "뒤로 가기", exact: true }).click();
    await expect(page).toHaveURL(/\/home$/);
    await expectVideoPlaying(page);
  }

  // Shop: select a coin costume, buy it, apply from the purchase modal.
  await openShop(page);
  await expect(page.getByLabel("광부냥 미리보기", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "착용 중", exact: true }),
  ).toBeDisabled();
  // 미해금 등급은 미리볼 수 있지만 적용 동작은 자물쇠만 보인다.
  await page.getByRole("button", { name: "귀족냥", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "잠김", exact: true }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "잭팟냥", exact: true }).click();
  await expect(page.getByLabel("잭팟냥 미리보기", { exact: true })).toBeVisible();
  const salary = page.getByRole("button", { name: "주식냥이", exact: true });
  // The salary cat and jackpot became 200-coin costumes (11-05), so they show a price, not a level.
  await expect(salary).toContainText("200");
  await expect(page.getByText("잭팟냥", { exact: true })).toHaveCount(1);
  await salary.click();
  await expect(
    page.getByLabel("주식냥이 미리보기", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("주식냥이", { exact: true })).toHaveCount(1);
  await expect(
    page.getByRole("button", { name: "200코인으로 구매", exact: true }),
  ).toBeEnabled();
  // A real salary-cat video loads and plays, rather than the default fallback poster.
  await expect
    .poll(() =>
      page
        .getByLabel("주식냥이 미리보기", { exact: true })
        .locator("video")
        .evaluate(
          (v: HTMLVideoElement) =>
            v.readyState >= 2 && v.videoWidth === 1280 && v.currentTime > 0,
        ),
    )
    .toBe(true);
  await page.getByRole("button", { name: "선비냥이", exact: true }).click();
  await page
    .getByRole("button", { name: "200코인으로 구매", exact: true })
    .click();
  await expect(page.getByText("구매했어요", { exact: true })).toBeVisible();
  await expect(
    page.getByLabel("선비냥이 코스튬", { exact: true }),
  ).toBeVisible();
  // Buying does not apply it yet.
  expect((await wallet(page)).equippedOutfitId).toBeNull();
  // The screen's own button now also reads 적용하기; the modal's is the last one.
  await page
    .getByRole("button", { name: "적용하기", exact: true })
    .last()
    .click();

  // Back on the home with the new costume; the shop shows the balance spent.
  await expect(page).toHaveURL(/\/home$/);
  const saved = await wallet(page);
  expect(saved.balance).toBe(305);
  expect(saved.equippedOutfitId).toBe("outfit-03");
  // The coin chip over the video opens the history, newest first with the amount in front.
  await page
    .getByRole("button", { name: "보유 코인 305개, 코인 내역 보기", exact: true })
    .click();
  await expect(page).toHaveURL(/\/coins\/history$/);
  const history = page.getByLabel(/^[+-]\d[\d,]* .+, \d\d:\d\d$/);
  await expect(history).toHaveCount(3);
  await expect(history.nth(0)).toHaveText(/^-200 코스튬 구매/);
  await expect(history.nth(1)).toHaveText(/^\+5 출석체크/);
  await expect(history.nth(2)).toHaveText(/^\+500 시작 선물/);
  await page.getByRole("button", { name: "뒤로 가기", exact: true }).click();
  await expect(page).toHaveURL(/\/home$/);
  await openShop(page);
  await balance(page, 305);
  await expect(page.getByRole("button", { name: "광부냥", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "선비냥이", exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "광부냥", exact: true }),
  ).toContainText("보유 중");
  await expect(
    page.getByRole("button", { name: "굴비냥", exact: true }),
  ).toContainText("출석 7일");
  await expect(page.getByRole("button", { name: "굴비냥", exact: true })).toBeDisabled();
  await expect(
    page.getByLabel("준비 중인 코스튬, 도전과제 달성하기", {
      exact: true,
    }),
  ).toHaveCount(2);
  await expect(
    page.getByLabel("선비냥이 미리보기", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "선비냥이", exact: true }),
  ).toContainText("착용 중");
  await expect(
    page.getByRole("button", { name: "착용 중", exact: true }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "유령냥이", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "200코인으로 구매", exact: true }),
  ).toBeEnabled();
  await expect(page.getByText(/모자라요/)).toHaveCount(0);

  expect(errors).toEqual([]);
});

test("the top rank appears on the home and a costume refund is acknowledged once", async ({
  page,
}) => {
  // Fixed answers (ui-ux-fixtures), with the top level and a pending refund on top.
  await session(page);
  const wallet = { balance: 200, passive: { collectable: 0, collectedToday: 0, dailyLimit: 30, nextAt: null }, equippedOutfitId: null };
  await page.route("**/api/v1/budget/today", (route) =>
    route.fulfill({ json: { ...todayAnswer(), characterPoints: 500, characterDelta: 0 } }),
  );
  let pending = true;
  await page.route("**/api/v1/coins/check-in", (route) =>
    route.fulfill({
      json: {
        wallet: { ...wallet, balance: 400 },
        rewards: pending
          ? [
              {
                id: 987654,
                reason: "REFUND",
                amount: 200,
                refDate: null,
                createdAt: new Date().toISOString(),
              },
            ]
          : [],
      },
    }),
  );
  await page.route("**/api/v1/coins/rewards/ack", (route) => {
    expect(route.request().postDataJSON()).toEqual({ ids: [987654] });
    pending = false;
    return route.fulfill({ status: 204 });
  });
  await Promise.all([checkedIn(page), page.goto("/home")]);
  await expect(page.getByText(/코스튬은 계속 쓸 수 있어요/)).toBeVisible();
  await closeReward(page, "코스튬 구매 코인을 돌려드려요", 200, false);
  await expect.poll(() => pending).toBe(false);
  await expect(page.getByRole("button", { name: "왕족 등급, 등급 안내 열기" })).toBeVisible();
  await expect(page.getByRole("progressbar")).toHaveCount(0);
  await expect(
    page.getByText("광부에서 시작! 예산을 지키면 조금씩 올라가요", {
      exact: true,
    }),
  ).toHaveCount(0);
  await Promise.all([checkedIn(page), page.reload()]);
  await expect(
    page.getByRole("heading", { name: "코스튬 구매 코인을 돌려드려요" }),
  ).toHaveCount(0);
});

test("collect takes the coins that accrued since the first check-in (accrual mocked)", async ({
  page,
}) => {
  // Accrual needs real hours, so the answers are fixed here.
  await session(page);
  const passive = (collectable: number, collectedToday: number) => ({
    collectable,
    collectedToday,
    dailyLimit: 10,
    nextAt: "2026-10-21T15:12:00+09:00",
  });
  await page.route("**/api/v1/coins/check-in", (route) =>
    route.fulfill({
      json: {
        wallet: {
          balance: 200,
          passive: passive(3, 0),
          equippedOutfitId: null,
        },
        rewards: [],
      },
    }),
  );
  // Production lists only the miner among level costumes; five locked slots (농부~왕족) fill the six.
  await page.route("**/api/v1/outfits", (route) =>
    route.fulfill({
      json: {
        balance: 200,
        equippedOutfitId: null,
        peakLevel: 1,
        items: [
          {
            id: "costume-lv1",
            name: "광부냥",
            price: null,
            unlockLevel: 1,
            owned: true,
            equipped: true,
          },
          {
            id: "outfit-01",
            name: "잭팟냥",
            price: 200,
            unlockLevel: null,
            owned: false,
            equipped: false,
          },
        ],
      },
    }),
  );
  // The shop reads the wallet again on its own.
  await page.route("**/api/v1/coins", (route) =>
    route.fulfill({
      json: { balance: 200, passive: passive(3, 0), equippedOutfitId: null },
    }),
  );
  let collects = 0;
  await page.route("**/api/v1/coins/collect", (route) => {
    collects++;
    return route.fulfill({
      json: {
        collected: 3,
        wallet: {
          balance: 203,
          passive: passive(0, 3),
          equippedOutfitId: null,
        },
      },
    });
  });
  await Promise.all([checkedIn(page), page.goto("/home")]);
  await openShop(page);
  await expect(
    page.getByLabel("준비 중인 코스튬, 등급 달성 시 해금", { exact: true }),
  ).toHaveCount(5);
  await expect(
    page
      .getByLabel("준비 중인 코스튬, 등급 달성 시 해금", { exact: true })
      .first(),
  ).toBeVisible();
  await page.goBack();
  await openCoins(page);
  await balance(page, 200);
  await page.getByRole("button", { name: "모으기 +3", exact: true }).click();
  await balance(page, 203);
  await expect(
    page.getByRole("button", { name: "모으기", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByText(/^다음 코인은 오후 3:12에 쌓여요$/),
  ).toBeVisible();
  expect(collects).toBe(1);
});

test("home grants attendance once and the calendar shows today's credit", async ({ page }) => {
  await onboard(page);
  await closeReward(page, "시작 선물 500코인", 500);
  await page.getByRole("button", { name: "출석체크 열기" }).click();
  await expect(page.getByText(/오늘 출석 보상/)).toBeVisible();
  await page.getByRole("button", { name: "확인", exact: true }).click();
  await page.reload();
  await expect(page.getByRole("button", { name: "보유 코인 505개, 코인 내역 보기" })).toBeVisible();
  const coins = await rows<{ reason: string }>(page, "coins");
  expect(coins.filter(c => c.reason === "ATTENDANCE")).toHaveLength(1);
});

test("budget bonus rolls into the chip once without blocking home", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-28T10:00:00+09:00") });
  await onboard(page);
  await closeReward(page, "시작 선물 500코인", 500);
  await page.clock.setSystemTime(new Date("2026-12-29T10:00:00+09:00"));
  await page.reload();
  const chip = page.getByRole("button", { name: "보유 코인 515개, 코인 내역 보기" });
  const bonus = chip.getByText("+5", { exact: true });
  await expect(bonus).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(bonus).toHaveCount(0);
  await expect(chip.getByText("515", { exact: true })).toBeVisible();
  await page.reload();
  await expect(chip).toBeVisible();
  await expect(bonus).toHaveCount(0);
  const coins = await rows<{ reason: string; notifiedAt: string | null }>(page, "coins");
  const awards = coins.filter(c => c.reason === "BUDGET_BONUS");
  expect(awards).toHaveLength(1);
  expect(awards[0].notifiedAt).toBeTruthy();
});

test("collecting real accrued coins updates the card, the history and the home without a reload", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-28T10:00:00+09:00") });
  await onboard(page);
  await closeReward(page, "시작 선물 500코인", 500);
  await page.clock.fastForward("02:05:00");
  await openCoins(page);
  await balance(page, 505);
  await page.getByRole("button", { name: "모으기 +2", exact: true }).click();
  await balance(page, 507);
  await expect(page.getByLabel(/^\+2 코인 모으기, /)).toBeVisible();
  await expect(page.getByRole("button", { name: "모으기", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "뒤로 가기", exact: true }).click();
  await expect(page.getByRole("button", { name: "보유 코인 507개, 코인 내역 보기", exact: true })).toBeVisible();
  const coins = await rows<{ reason: string; amount: number }>(page, "coins");
  expect(coins.filter((c) => c.reason === "PASSIVE").map((c) => c.amount)).toEqual([2]);
});

test("a purchase that cannot be saved takes no coins and can be tried again", async ({ page }) => {
  await onboard(page);
  await closeReward(page, "시작 선물 500코인", 500);
  await openShop(page);
  await page.getByRole("button", { name: "선비냥이", exact: true }).click();
  const buy = page.getByRole("button", { name: "200코인으로 구매", exact: true });
  await expect(buy).toBeEnabled();
  // Storage fills up part way through the request: the first row is written, a later one is refused.
  await page.evaluate(() => {
    const real = Storage.prototype.setItem;
    let n = 0;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key.startsWith("flexable.ledger3:") && ++n > 1) {
        Storage.prototype.setItem = real;
        throw new DOMException("full", "QuotaExceededError");
      }
      return real.call(this, key, value);
    };
  });
  await buy.click();
  await expect(page.getByText(/기기에 저장된 기록을 읽거나 쓰지 못했어요/)).toBeVisible();
  await expect(page.getByText("구매했어요", { exact: true })).toHaveCount(0);
  await balance(page, 505);
  expect((await wallet(page)).balance).toBe(505);
  expect((await rows<{ reason: string }>(page, "coins")).map((c) => c.reason).sort()).toEqual(["ATTENDANCE", "SIGNUP_GIFT"]);
  expect(await rows(page, "outfits")).toEqual([]);

  await buy.click();
  await expect(page.getByText("구매했어요", { exact: true })).toBeVisible();
  expect((await wallet(page)).balance).toBe(305);
  expect(await rows(page, "outfits")).toHaveLength(1);
});

test("루카는 별도 캐릭터로 구매하고 착용하며 AI 메이트 선택을 바꾸지 않는다", async ({ page }) => {
  await onboard(page);
  await closeReward(page, "시작 선물 500코인", 500);
  await page.evaluate(() => localStorage.setItem("chatbot.mate", "FRIEND"));
  await openShop(page);
  for (const name of ["탄이", "모리"])
    await expect(page.getByRole("tab", { name: name + " 출시 예정" })).toBeDisabled();
  await page.getByRole("tab", { name: "솔이 캐릭터" }).click();
  await expect(page.getByRole("button", { name: "루카", exact: true })).toHaveCount(0);
  await expect(page.getByLabel("준비 중인 코스튬, 업데이트 예정")).toHaveCount(2);
  await page.getByRole("tab", { name: "루카 캐릭터" }).click();
  await expect(page.getByRole("button", { name: "광부냥", exact: true })).toHaveCount(0);
  await page.getByRole("tab", { name: "보유 중" }).click();
  await expect(page.getByText("표시할 코스튬이 없어요")).toBeVisible();
  await page.getByRole("tab", { name: "코인 상품" }).click();
  const video = page.getByLabel("루카 미리보기", { exact: true }).locator("video");
  await expect(video).toHaveJSProperty("loop", true);
  await expect(video).toHaveJSProperty("muted", true);
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(0);
  await page.getByRole("button", { name: "200코인으로 구매" }).click();
  await expect(page.getByText("구매했어요", { exact: true })).toBeVisible();
  expect(await wallet(page)).toMatchObject({ balance: 305, equippedOutfitId: null });
  await page.getByRole("button", { name: "적용하기", exact: true }).last().click();
  await expect(page).toHaveURL(/\/home$/);
  await page.reload();
  await expect.poll(async () => (await wallet(page)).equippedOutfitId).toBe("outfit-09");
  expect(await page.evaluate(() => localStorage.getItem("chatbot.mate"))).toBe("FRIEND");
});
