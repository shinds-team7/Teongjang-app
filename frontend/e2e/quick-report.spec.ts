import { test, expect, type Page } from "@playwright/test";
import { closeGift, onboard, rows } from "./helpers";

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
async function preview(page: Page, line: string) {
  await button(page, "한 줄 입력").click();
  await page.getByLabel("내용과 금액", { exact: true }).fill(line);
  await button(page, "입력 내용 확인").click();
}

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-15T12:00:00+09:00") });
  await onboard(page);
  await closeGift(page);
});

test("한 줄 입력은 확인 뒤 저장하고 수정한 분류를 기억하며 미래 지출을 분리한다", async ({ page }) => {
  await preview(page, "어제 택시 8500");
  await expect(page.getByRole("radio", { name: "교통", exact: true })).toHaveAttribute("aria-checked", "true");
  expect(await rows(page, "transactions")).toHaveLength(0);
  await page.getByRole("radio", { name: "식비", exact: true }).click();
  await button(page, "기록하기").click();
  await expect.poll(() => rows(page, "transactions")).toMatchObject([{ title: "택시", amount: 8500 }]);
  const [tx] = await rows<{ occurredAt: number }>(page, "transactions");
  expect(new Date(tx.occurredAt + 9 * 3600000).toISOString().slice(0, 10)).toBe("2026-12-14");
  await preview(page, "택시 12000");
  await expect(page.getByRole("radio", { name: "식비", exact: true })).toHaveAttribute("aria-checked", "true");
  await button(page, "기록하기").click();
  await expect.poll(() => rows(page, "transactions")).toHaveLength(2);
  await button(page, "되돌리기").click();
  await expect.poll(() => rows(page, "transactions")).toHaveLength(1);
  await preview(page, "금요일 약속 3만원");
  await expect(page.getByLabel("예정 지출 내용", { exact: true })).toHaveValue("약속");
  expect(await rows(page, "plans")).toHaveLength(0);
  await button(page, "예정 지출 등록").click();
  await expect.poll(() => rows(page, "plans")).toMatchObject([{ date: "2026-12-18", amount: 30000 }]);
  expect(await rows(page, "transactions")).toHaveLength(1);
});

test("미래 수입은 거절하고 오늘 수입은 확인해야 저장한다", async ({ page }) => {
  await button(page, "한 줄 입력").click();
  const line = page.getByLabel("내용과 금액", { exact: true });
  await line.fill("내일 월급 250만원");
  await button(page, "입력 내용 확인").click();
  await expect(page.getByText(/수입은 오늘까지/)).toBeVisible();
  await line.fill("월급 250만원");
  await button(page, "입력 내용 확인").click();
  await expect(page.getByRole("radio", { name: "급여", exact: true })).toHaveAttribute("aria-checked", "true");
  expect(await rows(page, "transactions")).toHaveLength(0);
  await button(page, "기록하기").click();
  await expect.poll(() => rows(page, "transactions")).toMatchObject([{ type: "INCOME", amount: 2500000, title: "월급" }]);
});

test("기본 지출을 연속 입력하고 과거 거래를 오늘로 복사한다", async ({ page }) => {
  await preview(page, "어제 택시 8500");
  await button(page, "기록하기").click();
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
    await button(page, "최근 분류 교통").click();
    await button(page, "기록하기").click();
    await expect.poll(async () => (await rows(page, "transactions")).some(t => t.amount === amount)).toBe(true);
    test.info().annotations.push({ type: "자동 입력 시간", description: String(Date.now() - start) });
  }
  expect(await rows(page, "transactions")).toHaveLength(5);
});

test("리포트는 AI 확인 전 호출과 임의 금액을 차단한다", async ({ page }) => {
  await preview(page, "점심 12000");
  await button(page, "기록하기").click();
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
