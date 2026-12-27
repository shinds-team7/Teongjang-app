import { test, expect, type Page } from "@playwright/test";
import { closeGift, onboard, rows } from "./helpers";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const field = (page: Page) => page.getByLabel("한 줄 입력", { exact: true });
async function record(page: Page, line: string) {
  await field(page).fill(line);
  await button(page, "바로 기록").click();
  await expect(field(page)).toHaveValue("");
  await expect(page).toHaveURL(/\/home$/);
}

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-15T12:00:00+09:00") });
  await onboard(page);
  await closeGift(page);
});

test("홈에서 바로 저장한 거래와 미래 지출을 따로 되돌릴 수 있다", async ({ page }) => {
  const hero = page.getByLabel("오늘 예산 카드", { exact: true });
  const original = await hero.getByLabel(/오늘 쓸 수 있는 돈/).getAttribute("aria-label");
  await record(page, "어제 택시 8500");
  const [tx] = await rows<{ occurredAt: number }>(page, "transactions");
  expect(new Date(tx.occurredAt + 9 * 3600000).toISOString().slice(0, 10)).toBe("2026-12-14");
  await expect(page.getByText(/교통 8,500원/)).toBeVisible();
  await button(page, "되돌리기").click();
  await expect.poll(() => rows(page, "transactions")).toHaveLength(0);
  await field(page).fill("금요일 약속 3만원");
  await field(page).press("Enter");
  await expect(field(page)).toHaveValue("");
  await expect(page).toHaveURL(/\/home$/);
  expect(await rows(page, "plans")).toMatchObject([{ date: "2026-12-18", amount: 30000 }]);
  expect(await rows(page, "transactions")).toHaveLength(0);
  await expect(hero.getByLabel(/오늘 쓸 수 있는 돈/)).not.toHaveAttribute("aria-label", original!);
  await button(page, "되돌리기").click();
  await expect.poll(() => rows(page, "plans")).toHaveLength(0);
  await expect(hero.getByLabel(/오늘 쓸 수 있는 돈/)).toHaveAttribute("aria-label", original!);
});

test("불완전한 입력과 미래 수입은 남겨 두고 오늘 수입은 한 번만 저장한다", async ({ page }) => {
  for (const text of ["내일 15000", "내일 월급 250만원"]) {
    await field(page).fill(text);
    await button(page, "바로 기록").click();
    await expect(page.getByText(/수입은 오늘까지/)).toBeVisible();
    await expect(field(page)).toHaveValue(text);
  }
  expect(await rows(page, "transactions")).toHaveLength(0);
  expect(await rows(page, "plans")).toHaveLength(0);
  await field(page).fill("월급 250만원");
  await button(page, "바로 기록").dblclick();
  await expect(field(page)).toHaveValue("");
  expect(await rows(page, "transactions")).toMatchObject([{ type: "INCOME", amount: 2500000, title: "월급" }]);
});

test("저장 실패 시 홈 입력을 보존하고 재시도해도 거래가 중복되지 않는다", async ({ page }) => {
  await page.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith("flexable.ledger3:transactions")) {
        Storage.prototype.setItem = write;
        throw new Error("storage unavailable");
      }
      write.call(this, key, value);
    };
  });
  await field(page).fill("점심 12000");
  await button(page, "바로 기록").click();
  await expect(page.getByText(/저장을 확인하지 못했어요/)).toBeVisible();
  await expect(field(page)).toHaveValue("점심 12000");
  expect(await rows(page, "transactions")).toHaveLength(0);
  await button(page, "바로 기록").click();
  await expect(field(page)).toHaveValue("");
  expect(await rows(page, "transactions")).toMatchObject([{ title: "점심", amount: 12000 }]);
});

test("기본 지출을 연속 입력하고 과거 거래를 오늘로 복사한다", async ({ page }) => {
  await record(page, "어제 택시 8500");
  await expect.poll(() => rows(page, "transactions")).toHaveLength(1);
  const [original] = await rows<{ id: number }>(page, "transactions");
  await page.goto("/transactions/" + original.id);
  await button(page, "오늘 날짜로 복사").click();
  await expect(page).toHaveURL(/transactions\/new\?copy=/);
  await expect(page.getByRole("textbox", { name: "금액", exact: true })).toHaveValue("8,500");
  await button(page, "기록하기").click();
  await expect.poll(() => rows(page, "transactions")).toHaveLength(2);
  const copy = (await rows<{ id: number; occurredAt: number }>(page, "transactions")).find(r => r.id !== original.id)!;
  expect(new Date(copy.occurredAt + 9 * 3600000).toISOString().slice(0, 10)).toBe("2026-12-15");
  await page.goto("/home");
  for (const amount of [2400, 3000, 3500]) {
    const open = button(page, "거래 추가");
    await expect(open).toBeVisible();
    const start = Date.now();
    await open.click();
    const field = page.getByLabel("금액", { exact: true });
    await expect(field).toBeFocused();
    await field.fill(String(amount));
    await expect(page.getByRole("button", { name: /최근 분류/ })).toHaveCount(0);
    await expect(page.getByText("카테고리", { exact: true })).toHaveCount(0);
    await page.getByRole("radio", { name: "교통", exact: true }).click();
    await button(page, "기록하기").click();
    await expect.poll(async () => (await rows(page, "transactions")).some(t => t.amount === amount)).toBe(true);
    test.info().annotations.push({ type: "자동 입력 시간", description: String(Date.now() - start) });
  }
  expect(await rows(page, "transactions")).toHaveLength(5);
});

test("리포트는 AI 확인 전 호출과 임의 금액을 차단한다", async ({ page }) => {
  await record(page, "점심 12000");
  await expect.poll(() => rows(page, "transactions")).toMatchObject([{ amount: 12000 }]);
  await page.addInitScript(() => {
    let calls = 0;
    Object.assign(window, { __flexableE2ENano: {
      status: async () => {
        if (!localStorage.getItem("mate.adultConfirmed")) throw Error("before age check");
        return "AVAILABLE";
      },
      generate: async () => {
        if (++calls === 1) throw Error("unavailable");
        return calls === 2 ? "999,999원" : "1";
      },
      release: async () => {},
    } });
  });
  await page.goto("/analysis");
  await button(page, "이번 달·수입일 리포트").click();
  const report = page.getByRole("dialog");
  const explain = button(page, "AI 메이트로 지출 변화 보기");
  await explain.click();
  await expect(report.getByText(/만 18세 이상 확인/)).toBeVisible();
  await page.evaluate(() => localStorage.setItem("mate.adultConfirmed", "yes"));
  await explain.click();
  await expect(report.getByText(/AI 설명을 불러오지/)).toBeVisible();
  await expect(report.getByText("지출 12,000원 · 1건")).toBeVisible();
  await explain.click();
  await expect(report.getByText(/고르지 못했어요/)).toBeVisible();
  await expect(report).not.toContainText("999,999");
  await explain.click();
  await expect(report.getByText(/식비 지출은 0원에서 12,000원/)).toBeVisible();
  await report.getByText("수입일부터", { exact: true }).click();
  await expect(report.getByText(/식비 지출은/)).toHaveCount(0);
});
