/// <reference types="node" />
// AI 메이트 screens with a FAKE on-device model (web only, globalThis.__flexableE2ENano, src/service/mate/nano.ts).
// The fake returns fixed intent JSON; these tests check the app's flow and that nothing is saved before
// the user confirms. They are not Gemini Nano results: real inference is checked on an Android device.
import { test, expect, type Page } from "@playwright/test";
import { closeGift, onboard, rows } from "./helpers";

type FakeOptions = { status?: string; intents?: Record<string, unknown>; comment?: string };

async function fakeNano(page: Page, { status = "AVAILABLE", intents = {}, comment = "천천히 써 봐요." }: FakeOptions) {
  await page.addInitScript(
    ({ status, intents, comment }) => {
      (globalThis as Record<string, unknown>).__flexableE2ENano = {
        present: true,
        status: async () => status,
        download: async () => () => {},
        release: async () => {},
        async generate(input: { system: string; prompt: string; onChunk?: (t: string) => void }) {
          if (input.system.includes("입력 해석기")) return JSON.stringify(intents[input.prompt] ?? { intent: "OTHER" });
          // The comment after the app's sentence (a real model writes its own).
          input.onChunk?.(comment);
          return comment;
        },
      };
      localStorage.setItem("chatbot.mate", "ANALYST");
    },
    { status, intents, comment },
  );
}

async function openMate(page: Page) {
  await page.getByRole("button", { name: "AI 메이트", exact: true }).click();
  await expect(page).toHaveURL(/\/chatbot$/);
}

test("AI 메이트 (fake model): an unsupported device says so and only offers to close", async ({ page }) => {
  await fakeNano(page, { status: "UNAVAILABLE" });
  await onboard(page);
  await closeGift(page);
  await openMate(page);
  await expect(page.getByText("이 기기에서는 AI 메이트를 지원하지 않아요", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "준비하기", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "닫기", exact: true }).click();
  await expect(page).toHaveURL(/\/home$/);
});

test("AI 메이트 (fake model): a downloadable model offers 준비하기, not 'unsupported'", async ({ page }) => {
  await fakeNano(page, { status: "DOWNLOADABLE" });
  await onboard(page);
  await closeGift(page);
  await openMate(page);
  await expect(page.getByText("AI 메이트를 사용하려면 준비가 필요해요", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "준비하기", exact: true })).toBeVisible();
});

test("AI 메이트 (fake model): two records become two cards and nothing is saved until 기록하기", async ({ page }) => {
  const text = "점심 12000원 저녁 18000원 썼어";
  await fakeNano(page, {
    intents: {
      [text]: { intent: "RECORD", items: [{ type: "EXPENSE", title: "점심", amount: 12000, category: "식비" }, { type: "EXPENSE", title: "저녁", amount: 77777, category: "식비" }] },
    },
  });
  await onboard(page);
  await closeGift(page);
  await openMate(page);
  await page.getByLabel("AI 메이트에게 질문").fill(text);
  await page.getByRole("button", { name: "보내기", exact: true }).click();
  await expect(page.getByText("2건으로 나눠 봤어요. 확인하고 기록해 주세요.")).toBeVisible();
  // The model's invented 77,777 is replaced by what the user typed. (Not 9s: the home screen behind the chat can show
  // "999,999원" as this week's budget on some dates, and getByText also counts hidden elements.)
  await expect(page.getByText("18,000원", { exact: true })).toBeVisible();
  await expect(page.getByText("77,777원")).toHaveCount(0);
  expect(await rows(page, "transactions")).toHaveLength(0);
  const save = page.getByRole("button", { name: "기록하기", exact: true }).first();
  await save.dblclick();
  await expect(page.getByText("기록했어요", { exact: true })).toBeVisible();
  const saved = await rows<{ title: string; amount: number }>(page, "transactions");
  expect(saved.map((t) => [t.title, t.amount])).toEqual([["점심", 12000]]);
  await page.getByRole("button", { name: "취소", exact: true }).click();
  await expect(page.getByText("취소했어요", { exact: true })).toBeVisible();
  expect(await rows(page, "transactions")).toHaveLength(1);
});

test("AI 메이트 (fake model): today's budget comes from the ledger, the comment has no numbers", async ({ page }) => {
  const text = "오늘 얼마까지 써도 돼?";
  await fakeNano(page, { intents: { [text]: { intent: "BUDGET", scope: "today" } } });
  await onboard(page);
  await closeGift(page);
  await openMate(page);
  await page.getByRole("button", { name: "오늘 예산", exact: true }).click();
  await expect(page.getByText(/^오늘은 [\d,]+원까지 쓸 수 있어요\.\n천천히 써 봐요\.$/)).toBeVisible();
});

test("AI 메이트 (fake model): a comment with numbers is dropped and only the app's sentence shows", async ({ page }) => {
  const text = "오늘 얼마까지 써도 돼?";
  await fakeNano(page, { intents: { [text]: { intent: "BUDGET", scope: "today" } }, comment: "오늘 777,777원 남았어요." });
  await onboard(page);
  await closeGift(page);
  await openMate(page);
  await page.getByRole("button", { name: "오늘 예산", exact: true }).click();
  await expect(page.getByText(/^오늘은 [\d,]+원까지 쓸 수 있어요\.$/)).toBeVisible();
  await expect(page.getByText(/777,777/)).toHaveCount(0);
});

test("AI 메이트 (fake model): plain text input works from the menu and the chat, with no microphone", async ({ page }) => {
  const first = "오늘 얼마까지 써도 돼?";
  const second = "오늘 얼마 쓸 수 있어?";
  await fakeNano(page, { intents: { [first]: { intent: "BUDGET", scope: "today" }, [second]: { intent: "BUDGET", scope: "today" } } });
  await onboard(page);
  await closeGift(page);
  await openMate(page);
  const input = page.getByLabel("AI 메이트에게 질문");
  const send = page.getByRole("button", { name: "보내기", exact: true });
  await expect(send).toBeDisabled();
  await input.fill(first);
  await input.press("Enter");
  await expect(page.getByText(first, { exact: true })).toBeVisible();
  await expect(page.getByText(/^오늘은 [\d,]+원까지 쓸 수 있어요\./)).toBeVisible();
  await expect(input).toHaveValue("");
  await input.fill(second);
  await send.click();
  await expect(page.getByText(second, { exact: true })).toBeVisible();
  await expect(page.getByText(/^오늘은 [\d,]+원까지 쓸 수 있어요\./)).toHaveCount(2);
  await expect(page.getByRole("button", { name: /음성|마이크/ })).toHaveCount(0);
  await expect(page.getByRole("switch", { name: "AI 음성 답변" })).toHaveCount(0);
});
