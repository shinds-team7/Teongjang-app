/// <reference types="node" />
// AI 메이트 screens with a FAKE on-device model (web only, globalThis.__flexableE2ENano, src/service/mate/nano.ts).
// The fake returns fixed intent JSON; these tests check the app's flow and that nothing is saved before
// the user confirms. They are not Gemini Nano results: real inference is checked on an Android device.
import { test, expect, type Page } from "@playwright/test";
import { closeGift, onboard, rows } from "./helpers";

test("composer stops generation, preserves draft and ignores late result", async ({ page }) => {
  await fakeNano(page, {});
  await onboard(page);
  await closeGift(page);
  await openMate(page);
  const field = page.getByLabel("AI 메이트에게 질문");
  const send = page.getByRole("button", { name: "보내기", exact: true });
  await field.fill("멈춤 테스트");
  await send.click();
  await page.waitForFunction(() => "__resume" in window);
  await expect(send).toHaveCount(0);
  await field.fill("내일 얼마 써도 돼?");
  await page.getByRole("button", { name: "멈추기", exact: true }).click();
  await page.evaluate(() => (window as unknown as { __resume: () => void }).__resume());
  await expect(send).toBeEnabled();
  await expect(field).toHaveValue("내일 얼마 써도 돼?");
  await send.click();
  await expect(page.getByText(/가계부 이야기를 도와드릴게요/)).toHaveCount(0);
  await expect(send).toBeVisible();
});

type FakeOptions = { status?: string; intents?: Record<string, unknown>; comment?: string; adult?: boolean };

async function fakeNano(page: Page, { status = "AVAILABLE", intents = {}, comment = "천천히 써 봐요.", adult = true }: FakeOptions) {
  await page.addInitScript(
    ({ status, intents, comment, adult }) => {
      const g = globalThis as Record<string, unknown>;
      g.__nanoCalls = 0;
      g.__flexableE2ENano = {
        present: true,
        status: async () => {
          g.__nanoCalls = Number(g.__nanoCalls) + 1;
          return status;
        },
        download: async (emit: (event: object) => void) => {
          g.__downloads = Number(g.__downloads ?? 0) + 1;
          status = "DOWNLOADING";
          g.__finish = () => {
            status = "AVAILABLE";
            emit({ state: "completed" });
          };
          g.__fail = () => {
            status = "DOWNLOADABLE";
            emit({ state: "failed", code: "DISK" });
          };
          emit({ state: "started", total: 100000000 });
          emit({ state: "progress", bytes: 22000000 });
          return () => { delete g.__finish; };
        },
        release: async () => {},
        async generate(input: { system: string; prompt: string; onChunk?: (t: string) => void }) {
          if (input.prompt === "멈춤 테스트") await new Promise(resolve => { g.__resume = resolve; });
          if (input.system.includes("입력 해석기")) return JSON.stringify(intents[input.prompt] ?? { intent: "OTHER" });
          // The comment after the app's sentence (a real model writes its own).
          input.onChunk?.(comment);
          return comment;
        },
      };
      localStorage.setItem("chatbot.mate", "ANALYST");
      // The 18+ check has its own test; other tests start as already confirmed.
      if (adult) localStorage.setItem("mate.adultConfirmed", "yes");
    },
    { status, intents, comment, adult },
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
  await expect(page.getByText("AI 메이트 준비하기", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "준비하기", exact: true }).click();
  await expect(page).toHaveURL(/\/home$/);
  await openMate(page);
  await expect(page.getByText("22MB 받음")).toBeVisible();
  await expect(page.getByRole("progressbar")).toBeVisible();
  await expect(page.getByText("22% · 전체 100MB")).toBeVisible();
  await expect(page.getByRole("button", { name: "상태 확인" })).toBeVisible();
  await page.evaluate(() => {
    const now = Date.now;
    Date.now = () => now() + 61000;
  });
  await page.getByRole("button", { name: "닫기", exact: true }).click();
  await expect(page).toHaveURL(/\/home$/);
  await openMate(page);
  await expect(page.getByText("준비가 늦어지고 있어요")).toBeVisible();
  await page.getByRole("button", { name: "상태 확인" }).click();
  await expect(page.getByText("기기에서 아직 다운로드 중이라고 해요")).toBeVisible();
  await expect(page.getByText(/마지막 진행 알림은 22MB/)).toBeVisible();
  await page.getByRole("button", { name: "닫기", exact: true }).click();
  await expect(page).toHaveURL(/\/home$/);
  expect(await page.evaluate(() => {
    const g = globalThis as Record<string, unknown>;
    (g.__finish as () => void)();
    return g.__downloads;
  })).toBe(1);
  await openMate(page);
  await expect(page.getByRole("button", { name: "지난달과 비교", exact: true })).toBeVisible();
});

test("AI 메이트: a failed download while on home surfaces its cause and allows retry", async ({ page }) => {
  await fakeNano(page, { status: "DOWNLOADABLE" });
  await onboard(page);
  await closeGift(page);
  await openMate(page);
  await page.getByRole("button", { name: "준비하기", exact: true }).click();
  await expect(page).toHaveURL(/\/home$/);
  await page.evaluate(() => ((globalThis as Record<string, unknown>).__fail as () => void)());
  await openMate(page);
  await expect(page.getByText("저장 공간을 확보해 주세요")).toBeVisible();
  await page.getByRole("button", { name: "다시 시도", exact: true }).click();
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

test("AI 메이트 (fake model): today's budget comes from the ledger, no model comment", async ({ page }) => {
  const text = "오늘 얼마까지 써도 돼?";
  await fakeNano(page, { intents: { [text]: { intent: "BUDGET", scope: "today" } } });
  await onboard(page);
  await closeGift(page);
  await openMate(page);
  await page.getByLabel("AI 메이트에게 질문").fill(text);
  await page.getByLabel("AI 메이트에게 질문").press("Enter");
  await expect(page.getByText(/^오늘은 [\d,]+원까지 쓸 수 있어요\.$/)).toBeVisible();
});

test("AI 메이트 (fake model): a comment with numbers is dropped and only the app's sentence shows", async ({ page }) => {
  const text = "지금 내 주머니 사정 어때?";
  await fakeNano(page, { intents: { [text]: { intent: "BUDGET", scope: "today" } }, comment: "오늘 777,777원 남았어요." });
  await onboard(page);
  await closeGift(page);
  await openMate(page);
  await page.getByLabel("AI 메이트에게 질문").fill(text);
  await page.getByLabel("AI 메이트에게 질문").press("Enter");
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

// AI 답변 신고: the request to /api/ai-report is MOCKED here (no mail). The real function is unit-tested with a mocked Gmail.
function reportRoute(page: Page, statuses: (number | "offline")[]) {
  const bodies: Record<string, unknown>[] = [];
  const raw: string[] = [];
  let n = 0;
  page.on("request", (r) => {
    if (r.url().includes("/api/ai-report")) raw.push(r.postData() ?? "");
  });
  void page.route("**/api/ai-report", (route) => {
    const s = statuses[Math.min(n++, statuses.length - 1)];
    bodies.push(JSON.parse(route.request().postData() ?? "{}"));
    if (s === "offline") return route.abort("internetdisconnected");
    return route.fulfill({ status: s, contentType: "application/json", body: s === 200 ? '{"ok":true}' : '{"error":"send"}' });
  });
  return { bodies, raw };
}

test("AI 메이트 (fake model): report the newest answer from the header, nothing sent before 신고하기", async ({ page }) => {
  const text = "오늘 얼마까지 써도 돼?";
  await fakeNano(page, { intents: { [text]: { intent: "BUDGET", scope: "today" } } });
  const sent = reportRoute(page, [200]);
  await onboard(page);
  await closeGift(page);
  await openMate(page);
  await page.getByLabel("AI 메이트에게 질문").fill(text);
  await page.getByLabel("AI 메이트에게 질문").press("Enter");
  await expect(page.getByText(/^오늘은 [\d,]+원까지 쓸 수 있어요\./)).toBeVisible();
  const flag = page.getByRole("button", { name: "AI 답변 신고", exact: true });
  await expect(flag).toBeEnabled();
  await flag.click();
  await expect(page.getByRole("heading", { name: "AI 답변 신고" })).toBeVisible();
  const send = page.getByRole("button", { name: "신고하기", exact: true });
  await expect(send).toBeDisabled();
  await page.getByRole("radio", { name: "잘못된 정보" }).click();
  await expect(page.getByText("답변 원문 · 보내지 않음", { exact: true })).toBeVisible();
  await page.getByLabel("추가 설명 (선택)", { exact: true }).fill("숫자가 이상해요");
  await expect(page.getByText("추가 설명 · 숫자가 이상해요", { exact: true })).toBeVisible();
  // Using the AI 메이트 and opening the sheet sends nothing.
  expect(sent.raw).toHaveLength(0);
  await send.click();
  await expect(page.getByText("신고를 보냈어요", { exact: true })).toBeVisible();
  expect(sent.bodies).toHaveLength(1);
  const body = sent.bodies[0];
  expect(Object.keys(body).sort()).toEqual(["appVersion", "detail", "id", "reason"]);
  expect(body).toMatchObject({ reason: "WRONG", detail: "숫자가 이상해요" });
  expect(sent.raw[0]).not.toContain(text);
  // The only answer is reported: the button turns off.
  await expect(flag).toBeDisabled();
});

test("AI 메이트 (fake model): report an older answer with its text; a failure keeps the sheet for retry", async ({ page }) => {
  const budget = "오늘 얼마까지 써도 돼?";
  const record = "점심 12000원 저녁 18000원 썼어";
  await fakeNano(page, {
    intents: {
      [budget]: { intent: "BUDGET", scope: "today" },
      [record]: { intent: "RECORD", items: [{ type: "EXPENSE", title: "점심", amount: 12000, category: "식비" }, { type: "EXPENSE", title: "저녁", amount: 18000, category: "식비" }] },
    },
  });
  const sent = reportRoute(page, [502, 200]);
  await onboard(page);
  await closeGift(page);
  await openMate(page);
  const input = page.getByLabel("AI 메이트에게 질문");
  await input.fill(budget);
  await input.press("Enter");
  await expect(page.getByText(/^오늘은 [\d,]+원까지 쓸 수 있어요\./)).toBeVisible();
  await input.fill(record);
  await input.press("Enter");
  await expect(page.getByText("2건으로 나눠 봤어요. 확인하고 기록해 주세요.")).toBeVisible();
  await page.getByRole("button", { name: "AI 답변 신고", exact: true }).click();
  const answers = page.getByRole("radiogroup", { name: "신고할 답변" }).getByRole("radio");
  await expect(answers).toHaveCount(2);
  await expect(answers.first()).toBeChecked();
  await expect(answers.first()).toContainText("2건으로 나눠 봤어요");
  await answers.nth(1).click();
  await page.getByRole("radio", { name: "기타" }).click();
  await page.getByRole("switch", { name: "답변 원문 함께 보내기" }).click();
  await expect(page.getByText(/^답변 원문 · 오늘은 [\d,]+원까지/)).toBeVisible();
  const send = page.getByRole("button", { name: "신고하기", exact: true });
  await send.click();
  await expect(page.getByText("보내지 못했어요. 다시 시도해 주세요.", { exact: true })).toBeVisible();
  await expect(page.getByText("신고를 보냈어요", { exact: true })).toHaveCount(0);
  await send.click();
  await expect(page.getByText("신고를 보냈어요", { exact: true })).toBeVisible();
  expect(sent.bodies).toHaveLength(2);
  // The retry is the same report (the server sends one mail per id).
  expect(sent.bodies[1].id).toBe(sent.bodies[0].id);
  expect(sent.bodies[1]).toMatchObject({ reason: "OTHER" });
  expect(String(sent.bodies[1].answer)).toMatch(/^오늘은 [\d,]+원까지 쓸 수 있어요\./);
  expect(sent.raw.join("")).not.toContain(record);
  // One answer is left to report; nothing was saved to the ledger by reporting.
  await page.getByRole("button", { name: "AI 답변 신고", exact: true }).click();
  await expect(page.getByRole("radiogroup", { name: "신고할 답변" })).toHaveCount(0);
  expect(await rows(page, "transactions")).toHaveLength(0);
});

test("AI 메이트 (fake model): offline report fails without breaking the chat; no AI answer means no report", async ({ page }) => {
  const text = "오늘 얼마까지 써도 돼?";
  await fakeNano(page, { intents: { [text]: { intent: "BUDGET", scope: "today" } } });
  reportRoute(page, ["offline"]);
  await onboard(page);
  await closeGift(page);
  await openMate(page);
  await page.getByRole("button", { name: "지금 사도 될까?", exact: true }).click();
  const flag = page.getByRole("button", { name: "AI 답변 신고", exact: true });
  await expect(flag).toBeDisabled();
  const input = page.getByLabel("AI 메이트에게 질문");
  await input.fill(text);
  await input.press("Enter");
  await expect(page.getByText(/^오늘은 [\d,]+원까지 쓸 수 있어요\./)).toBeVisible();
  await flag.click();
  await page.getByRole("radio", { name: "개인정보 관련 문제" }).click();
  await page.getByRole("button", { name: "신고하기", exact: true }).click();
  await expect(page.getByText("인터넷 연결을 확인하고 다시 시도해 주세요.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "닫기" }).last().click();
  await expect(page.getByRole("heading", { name: "AI 답변 신고" })).toHaveCount(0);
  // The AI 메이트 keeps working and the answer can still be reported later.
  await input.fill(text);
  await input.press("Enter");
  await expect(page.getByText(/^오늘은 [\d,]+원까지 쓸 수 있어요\./)).toHaveCount(2);
  await expect(flag).toBeEnabled();
});

test("AI 메이트 (fake model): asks 18+ once before touching the model; closing keeps the ledger as it is", async ({ page }) => {
  await fakeNano(page, { adult: false });
  await onboard(page);
  await closeGift(page);
  await openMate(page);
  const title = page.getByText("AI 메이트는 만 18세 이상만 사용할 수 있어요", { exact: true });
  await expect(title).toBeVisible();
  // Nothing asked Gemini Nano yet (no status check, download or answer).
  expect(await page.evaluate(() => (globalThis as Record<string, unknown>).__nanoCalls)).toBe(0);
  await page.getByRole("button", { name: "닫기", exact: true }).click();
  await expect(page).toHaveURL(/\/home$/);
  expect(await page.evaluate(() => localStorage.getItem("mate.adultConfirmed"))).toBeNull();
  await openMate(page);
  await expect(title).toBeVisible();
  await page.getByRole("button", { name: "만 18세 이상이에요", exact: true }).click();
  await expect(page.getByRole("button", { name: "지난달과 비교", exact: true })).toBeVisible();
  expect(await page.evaluate(() => (globalThis as Record<string, unknown>).__nanoCalls)).toBeGreaterThan(0);
  expect(await page.evaluate(() => localStorage.getItem("mate.adultConfirmed"))).toBe("yes");
  // Asked once: a new visit goes straight in.
  await page.getByRole("button", { name: "뒤로 가기", exact: true }).click();
  await expect(page).toHaveURL(/\/home$/);
  await openMate(page);
  await expect(page.getByRole("button", { name: "지난달과 비교", exact: true })).toBeVisible();
  await expect(title).toHaveCount(0);
});

test("five turns carry the purchase into a revised plan without saving", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-21T03:00:00Z"));
  await fakeNano(page, {});
  await onboard(page);
  await closeGift(page);
  await openMate(page);
  const input = page.getByLabel("AI 메이트에게 질문");
  const ask = async (text: string) => {
    await input.fill(text);
    await input.press("Enter");
  };
  const before = await rows(page, "plans");
  await ask("오늘 치킨 2만원 먹어도 돼?");
  await expect(page.getByText("오늘 20,000원 쓰면", { exact: true })).toBeVisible();
  await ask("맥주까지 하면 3만원인데?");
  await expect(page.getByText("오늘 30,000원 쓰면", { exact: true })).toBeVisible();
  await ask("그럼 내일 먹는 건?");
  await page.getByText("예정 지출로 등록", { exact: true }).click();
  await expect(page.getByText(/치킨 · 맥주, 예정 지출로 등록할까요/)).toBeVisible();
  await ask("금액만 32,000원으로 바꿔줘");
  await expect(page.getByText(/치킨 · 맥주, 예정 지출로 등록할까요/)).toHaveCount(2);
  await expect(page.getByText("32,000원", { exact: true }).last()).toBeVisible();
  expect(await rows(page, "plans")).toEqual(before);
});

test("reduced motion shows the mate poster without a video", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await fakeNano(page, {});
  await onboard(page);
  await closeGift(page);
  await openMate(page);
  const hero = page.getByLabel("메이트 스타일 바꾸기");
  await expect(hero.locator("img").first()).toBeVisible();
  await expect(page.locator("video")).toHaveCount(0);
  await hero.click();
  await expect(page.getByRole("button", { name: "루카 코치와 시작하기" })).toBeVisible();
  await expect(page.locator("video")).toHaveCount(0);
  await expect(page.getByLabel("루카 코치", { exact: true })).toBeVisible();
});

test("coach previews, switching in chat and attribution of earlier messages", async ({ page }) => {
  await fakeNano(page, {});
  await onboard(page);
  await closeGift(page);
  await openMate(page);
  const change = page.getByLabel("메이트 스타일 바꾸기");
  const menuVideo = change.locator("video");
  await expect(menuVideo).toHaveJSProperty("loop", true);
  await expect(menuVideo).toHaveJSProperty("muted", true);
  await expect.poll(() => menuVideo.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(0);
  const menuSource = await menuVideo.getAttribute("src");
  await change.click();
  await expect(page.getByText("내 통장을 지켜줄 AI 코치를 골라주세요")).toBeVisible();
  const icons = page.getByRole("button", { name: /탄이,|루카,|모리,/ });
  await expect(icons).toHaveCount(3);
  await expect(icons.nth(0)).toHaveAccessibleName(/탄이/);
  await expect(icons.nth(1)).toHaveAccessibleName(/루카/);
  await expect(icons.nth(2)).toHaveAccessibleName(/모리/);
  const video = page.locator("video");
  await expect(video).toHaveCount(1);
  await expect(video).toHaveAttribute("src", menuSource!);
  await expect(video).toHaveJSProperty("muted", true);
  await expect(video).toHaveJSProperty("loop", true);
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(0);
  await icons.nth(2).click();
  await expect(page.getByText("#다정한")).toBeVisible();
  await expect(video).toHaveCount(0);
  await page.getByRole("button", { name: "뒤로 가기", exact: true }).click();
  await expect(page.getByText("오늘은 어떤 숫자가 궁금하세요?")).toBeVisible();
  await change.click();
  await icons.nth(2).click();
  await page.getByRole("button", { name: "모리 코치와 시작하기" }).click();
  await expect(menuVideo).toHaveAttribute("src", menuSource!);
  await expect(page.getByText("오늘은 뭐가 고민이야?")).toBeVisible();
  const input = page.getByLabel("AI 메이트에게 질문");
  await input.fill("오늘 예산 얼마야?");
  await input.press("Enter");
  const original = page.getByText(/오늘은 .*까지 쓸 수 있어\./);
  await expect(original).toBeVisible();
  await input.fill("오늘 예산 얼마야?");
  await change.click();
  await page.getByRole("button", { name: "탄이, 솔직한 코치" }).click();
  await page.getByRole("button", { name: "탄이 코치와 시작하기" }).click();
  await expect(input).toHaveValue("오늘 예산 얼마야?");
  await input.press("Enter");
  await expect(page.getByText(/오늘 남은 한도는/)).toBeVisible();
  await expect(original).toBeVisible();
  await expect(page.getByText("모리", { exact: true })).toBeVisible();
  // 헤더와 새 답변의 이름
  await expect(page.getByText("탄이", { exact: true })).toHaveCount(2);
  await input.fill("오늘 예산이랑 총지출 알려줘");
  await input.press("Enter");
  await expect(page.getByText("이번 달 총지출", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("chatbot.mate"))).toBe("COACH");
});
