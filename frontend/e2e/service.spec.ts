/// <reference types="node" />
import { test, expect, type Locator, type Page } from "@playwright/test";
import { getConfig } from "expo/config";
import { readFileSync, writeFileSync } from "node:fs";
import { closeGift, rows, start } from "./helpers";
import { session } from "./ui-ux-fixtures";

// The whole app runs on the on-device ledger (src/local); nothing is sent to a server.
// The form CTA reads 기록하기 for a new transaction and 저장하기 when editing.
const SAVE = /^(기록하기|저장하기)$/;
// After a refused save the same button offers 다시 시도.
const SAVE_AGAIN = /^(기록하기|저장하기|다시 시도)$/;

/** 추정 잔액 on the home's calculation sheet (src/service/HomeScreen.tsx). */
async function estimated(page: Page) {
  await page.goto("/home");
  await page.getByRole("button", { name: "계산 근거 보기" }).click();
  const value = page.getByText("추정 잔액", { exact: true }).locator("xpath=following-sibling::*[1]");
  const text = await value.innerText();
  await page.keyboard.press("Escape");
  return Number(text.replace(/[^0-9-]/g, ""));
}
/** The saved budget settings row (balance, payday, seedBase, …). */
async function savedSettings(page: Page) {
  return (await rows<Record<string, unknown>>(page, "single")).find((r) => "payday" in r && "balance" in r)!;
}
/** The live balance stored with the settings: unchanged by seed-money edits. */
async function estimatedOnSettings(page: Page) {
  const s = await savedSettings(page);
  return s.balance as number;
}

test("device lifecycle: onboarding draft, records, edits, categories, reload and wiping everything", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const external: string[] = [];
  page.on("request", (r) => {
    const url = new URL(r.url());
    if (url.hostname !== "localhost" && url.hostname !== "cdn.jsdelivr.net") external.push(r.url());
  });
  await start(page);
  await page.getByLabel("생활비 잔액 (원)", { exact: true }).fill("1000000");
  // A refresh keeps the in-progress draft, with nothing saved yet.
  await page.reload();
  await expect(page.getByLabel("생활비 잔액 (원)", { exact: true })).toHaveValue("1,000,000");
  expect(await rows(page, "single").then((r) => r.filter((x) => "payday" in x))).toHaveLength(0);
  await page.getByRole("button", { name: "다음", exact: true }).click();
  await page.getByRole("button", { name: /^수입일 선택, / }).click();
  await page.getByRole("button", { name: "25일", exact: true }).click();
  await page.getByRole("button", { name: "25일로 정하기", exact: true }).click();
  await page.getByLabel("예정 수입액 (원)", { exact: true }).fill("2400000");
  await page.getByRole("button", { name: "다음", exact: true }).click();
  await page.getByRole("button", { name: "다음", exact: true }).click();
  await page.getByRole("button", { name: "+ 저축할 돈 추가", exact: true }).click();
  await page.getByLabel("이름", { exact: true }).fill("비상금");
  await page.getByLabel("금액 (원)", { exact: true }).fill("50000");
  await page.getByRole("button", { name: "완료", exact: true }).click();
  await expect(page).toHaveURL(/\/onboarding\/(protect|done)$/);
  if (/protect$/.test(page.url())) await page.getByRole("button", { name: "완료", exact: true }).click();
  await expect(page).toHaveURL(/\/onboarding\/done$/);
  await page.getByRole("button", { name: "홈으로", exact: true }).click();
  await expect(page).toHaveURL(/\/home$/);
  await closeGift(page);
  // Web must not ask for OS notification access or silently enable the Android payment collector.
  await page.goto("/payment-notifications");
  await expect(page.getByText(/최신 버전으로 업데이트하면 쓸 수 있어요/)).toBeVisible();
  await expect(page.getByRole("button", { name: "동의하고 자동 기록 켜기" })).toHaveCount(0);
  await page.goto("/home");
  await expect(page.getByText("아직 기록한 거래가 없어요", { exact: true })).toBeVisible();
  const before = await estimated(page);
  expect(before).toBe(1000000);

  const record = page.getByRole("button", { name: "거래 추가", exact: true });
  await record.click();
  // + opens the plain entry screen directly: no one-line, pasted text, screenshot or voice shortcuts (3.0).
  await expect(page).toHaveURL(/\/transactions\/new$/);
  for (const name of [/한 줄 입력/, /붙여넣기/, /스크린샷/, /음성/])
    await expect(page.getByRole("button", { name })).toHaveCount(0);
  await page.getByLabel("금액", { exact: true }).fill("1000000000000");
  await page.getByRole("button", { name: SAVE }).click();
  await expect(page.getByText("금액은 1원 이상, 1조 미만으로 입력해 주세요", { exact: true })).toBeVisible();
  await expect(page.getByLabel("금액", { exact: true })).toHaveValue("1,000,000,000,000");
  await page.getByLabel("금액", { exact: true }).fill("8500");
  await page.getByLabel("어디에 썼나요?", { exact: true }).fill("테스트 점심");
  await page.getByRole("button", { name: "+ 추가", exact: true }).click();
  await page.getByLabel("카테고리 이름 (20자 이내)", { exact: true }).fill("직접 만든 분류");
  await page.getByRole("button", { name: "추가하기", exact: true }).click();
  await expect(page.getByRole("radio", { name: "직접 만든 분류", exact: true })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("button", { name: SAVE_AGAIN }).click();
  await expect(page).toHaveURL(/\/home$/);
  expect(await estimated(page)).toBe(before - 8500);

  await page.getByRole("tab", { name: "내역", exact: true }).click();
  await expect(page.getByTestId("transaction-page-ALL").getByText("테스트 점심", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "+ 거래 추가", exact: true })).toHaveCount(0);
  await page.getByRole("tab", { name: "홈", exact: true }).click();
  await page.getByRole("button", { name: "거래 추가", exact: true }).click();
  await expect(page.getByRole("tab", { name: "지출", exact: true })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: "수입", exact: true }).click();
  await page.getByLabel("금액", { exact: true }).fill("50000");
  await page.getByRole("radio", { name: "급여", exact: true }).click();
  await expect(page.getByLabel("어디서 받았나요?", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: SAVE }).click();
  await expect(page).toHaveURL(/\/home$/);
  await page.getByRole("tab", { name: "내역", exact: true }).click();
  await expect(
    page.getByRole("button", { name: /급여, 50,000원, 상세 보기/ }).getByText("+50,000원", { exact: true }),
  ).toBeVisible();
  await page.getByRole("tab", { name: "분석", exact: true }).click();
  await expect(page.getByText("기록한 지출 1건", { exact: true })).toBeVisible();
  await expect(page.getByLabel("수입 50,000원", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "이번 달", exact: true }).click();
  await expect(page.getByText("기록한 지출 1건", { exact: true })).toBeVisible();

  await page.getByRole("tab", { name: "내역", exact: true }).click();
  await page.getByRole("tab", { name: "전체", exact: true }).click();
  await page.getByRole("button", { name: /테스트 점심, .*상세 보기/ }).click();
  await page.getByLabel("금액", { exact: true }).fill("7000");
  // Adding a category while editing must preserve the unsaved amount.
  await page.getByRole("button", { name: "+ 추가", exact: true }).click();
  await page.getByLabel("카테고리 이름 (20자 이내)", { exact: true }).fill("수정 중 추가");
  await page.getByRole("button", { name: "추가하기", exact: true }).click();
  await expect(page.getByLabel("금액", { exact: true })).toHaveValue("7,000");
  await page.getByRole("button", { name: SAVE }).click();
  await expect(page).toHaveURL(/\/transactions$/);
  await expect(page.getByRole("button", { name: /테스트 점심, 7,000원/ })).toBeVisible();
  await page.getByRole("tab", { name: "마이", exact: true }).click();
  await page.getByRole("button", { name: "카테고리 관리", exact: true }).click();
  await page.getByRole("button", { name: "수정 중 추가 삭제", exact: true }).click();
  await expect(
    page.getByText(
      "기록한 거래와 예정 지출은 같은 종류의 다른 카테고리로 옮겨져요. 옮길 곳이 없으면 '기타'를 새로 만들어요",
      { exact: true },
    ),
  ).toBeVisible();
  await page.getByRole("button", { name: "삭제", exact: true }).last().click();
  await expect(page.getByText("수정 중 추가", { exact: true }).filter({ visible: true })).toHaveCount(0);
  await page.goto("/transactions");
  await page.getByRole("button", { name: /테스트 점심, 7,000원/ }).click();
  await expect(page.getByRole("radio", { name: "기타", exact: true })).toHaveAttribute("aria-checked", "true");
  await page.getByRole("button", { name: "거래 삭제", exact: true }).click();
  await page.getByRole("button", { name: "삭제", exact: true }).click();
  await expect(page).toHaveURL(/\/transactions$/);
  await expect(page.getByText("테스트 점심", { exact: true })).toHaveCount(0);

  // Everything stays on the device across a reload.
  await page.reload();
  await expect(page.getByRole("button", { name: /급여, 50,000원, 상세 보기/ })).toBeVisible();

  // 마이 → 모든 기록 지우기 needs the confirm word, then the device starts over.
  await page.getByRole("tab", { name: "마이", exact: true }).click();
  await expect(page.getByRole("button", { name: "로그아웃" })).toHaveCount(0);
  await page.getByRole("button", { name: "모든 기록 지우기", exact: true }).click();
  const wipe = page.getByRole("button", { name: "모든 기록 지우기", exact: true });
  await expect(wipe).toBeDisabled();
  await page.getByLabel("확인을 위해 '삭제'를 입력해 주세요", { exact: true }).fill("삭제");
  await wipe.click();
  await page.getByRole("button", { name: "모두 지우기", exact: true }).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("button", { name: "고정지출·저축까지 설정하기", exact: true })).toBeVisible();
  expect(await rows(page, "transactions")).toHaveLength(0);
  expect(errors).toEqual([]);
  expect(external).toEqual([]);
});

async function recordAndOpenBackup(page: Page) {
  await start(page);
  await page.getByLabel("생활비 잔액 (원)", { exact: true }).fill("1000000");
  for (let i = 0; i < 3; i++) await page.getByRole("button", { name: "다음", exact: true }).click();
  await page.getByRole("button", { name: "완료", exact: true }).click();
  await page.getByRole("button", { name: "홈으로", exact: true }).click();
  await closeGift(page);
  await page.getByRole("button", { name: "거래 추가", exact: true }).click();
  await page.getByLabel("금액", { exact: true }).fill("4500");
  await page.getByRole("radio", { name: "카페", exact: true }).click();
  await page.getByLabel("어디에 썼나요?", { exact: true }).fill("백업 커피");
  await page.getByRole("button", { name: SAVE }).click();
  await expect(page).toHaveURL(/\/home$/);
  await page.getByRole("tab", { name: "마이", exact: true }).click();
  await page.getByRole("button", { name: /^백업·복원/ }).click();
  await expect(page).toHaveURL(/\/backup$/);
  await expect(page.getByText("아직 없어요", { exact: true })).toBeVisible();
}

async function wipeAndPick(page: Page, file: string) {
  await page.goto("/account/delete");
  await page.getByLabel("확인을 위해 '삭제'를 입력해 주세요", { exact: true }).fill("삭제");
  await page.getByRole("button", { name: "모든 기록 지우기", exact: true }).click();
  await page.getByRole("button", { name: "모두 지우기", exact: true }).click();
  await expect(page.getByRole("button", { name: "고정지출·저축까지 설정하기", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "백업 파일로 복원하기", exact: true }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "백업 파일 불러오기", exact: true }).click();
  await (await chooser).setFiles(file);
}

async function restoreAndCheck(page: Page) {
  await expect(page.getByText("백업 파일의 기록으로 이 기기의 기록 전체를 바꿔요. 지금 기록은 사라져요.", { exact: true })).toBeVisible({ timeout: 60000 });
  // The empty device is compared with the file (0 vs 1 transaction) and nothing newer would be lost.
  await expect(page.getByText("0건", { exact: true })).toBeVisible();
  await expect(page.getByText("1건", { exact: true })).toBeVisible();
  await expect(page.getByText("지금 기기에 백업 파일에 없는 최근 기록이 있어요", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "바꾸고 복원", exact: true }).click();
  await expect(page).toHaveURL(/\/home$/);
  await page.getByRole("tab", { name: "내역", exact: true }).click();
  await expect(page.getByText("백업 커피", { exact: true }).first()).toBeVisible();
}

test("a backup without a password asks once, saves at once and restores without a password", async ({ page }, testInfo) => {
  test.setTimeout(120000);
  await recordAndOpenBackup(page);
  await expect(page.getByLabel("암호 (10자 이상)", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "지금 백업하기", exact: true }).click();
  await expect(page.getByText("백업 파일을 가진 사람은 가계부 내용을 확인할 수 있어요.", { exact: true })).toBeVisible();
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 30000 }),
    page.getByRole("button", { name: "계속", exact: true }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^teongjang-backup-\d{4}-\d{2}-\d{2}\.tjl$/);
  const file = testInfo.outputPath("backup.tjl");
  await download.saveAs(file);
  await expect(page.getByText(/거래 1건과 설정을 백업했어요/)).toBeVisible({ timeout: 30000 });
  expect(readFileSync(file).subarray(0, 4).toString()).toBe("TJP1");
  // The notice comes only the first time.
  const [again] = await Promise.all([
    page.waitForEvent("download", { timeout: 30000 }),
    page.getByRole("button", { name: "지금 백업하기", exact: true }).click(),
  ]);
  expect(again.suggestedFilename()).toMatch(/\.tjl$/);

  await wipeAndPick(page, file);
  await restoreAndCheck(page);
});

test("a backup with a password is encrypted, and a wrong password is refused", async ({ page }, testInfo) => {
  test.setTimeout(180000);
  await recordAndOpenBackup(page);
  const password = "backup test pass";
  await page.getByRole("switch", { name: "백업 파일 암호" }).click();
  await page.getByLabel("암호 (10자 이상)", { exact: true }).fill(password);
  await page.getByLabel("암호 확인", { exact: true }).fill("different pass");
  await expect(page.getByRole("button", { name: "암호 켜기", exact: true })).toBeDisabled();
  await page.getByLabel("암호 확인", { exact: true }).fill(password);
  await page.getByRole("button", { name: "암호 켜기", exact: true }).click();
  await expect(page.getByRole("switch", { name: "백업 파일 암호" })).toHaveAttribute("aria-checked", "true");
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 60000 }),
    page.getByRole("button", { name: "지금 백업하기", exact: true }).click(),
  ]);
  const file = testInfo.outputPath("backup.tjl");
  await download.saveAs(file);
  await expect(page.getByText(/거래 1건과 설정을 백업했어요/)).toBeVisible({ timeout: 60000 });
  expect(readFileSync(file).subarray(0, 4).toString()).toBe("TJL3");

  await wipeAndPick(page, file);
  await page.getByLabel("백업 암호", { exact: true }).fill("wrong password");
  await page.getByRole("button", { name: "열기", exact: true }).click();
  await expect(page.getByText("암호가 맞지 않거나 파일이 손상됐어요", { exact: true })).toBeVisible({ timeout: 60000 });
  await page.getByLabel("백업 암호", { exact: true }).fill(password);
  await page.getByRole("button", { name: "열기", exact: true }).click();
  await restoreAndCheck(page);
});

test("a file that is not a backup is refused", async ({ page }, testInfo) => {
  await recordAndOpenBackup(page);
  const file = testInfo.outputPath("notes.tjl");
  writeFileSync(file, "this is not a backup file, just some text to pick by mistake");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "백업 파일 불러오기", exact: true }).click();
  await (await chooser).setFiles(file);
  await expect(page.getByText("텅장관리 백업 파일이 아니에요. 파일을 확인해 주세요", { exact: true })).toBeVisible();
});

test("AI 메이트 and the statement PDF say they are being updated", async ({ page }) => {
  await start(page);
  await page.getByLabel("생활비 잔액 (원)", { exact: true }).fill("1000000");
  await page.getByRole("button", { name: "다음", exact: true }).click();
  await page.getByRole("button", { name: "다음", exact: true }).click();
  await page.getByRole("button", { name: "거래내역서 PDF 등록", exact: true }).click();
  const notice = page.getByText("업데이트 중이에요", { exact: true });
  await expect(notice).toBeVisible();
  await expect(page.getByText(/^거래내역서 PDF 등록은 더 안전하게/)).toBeVisible();
  await page.getByRole("button", { name: "확인", exact: true }).click();
  await expect(notice).toHaveCount(0);
  await page.getByRole("button", { name: "다음", exact: true }).click();
  await page.getByRole("button", { name: "완료", exact: true }).click();
  await page.getByRole("button", { name: "홈으로", exact: true }).click();
  await closeGift(page);
  await page.getByRole("button", { name: "AI 메이트", exact: true }).click();
  await expect(page.getByText(/^AI 메이트는 더 안전하게/)).toBeVisible();
  await page.getByRole("button", { name: "확인", exact: true }).click();
  await expect(page).toHaveURL(/\/home$/);
  // An old link or notification to the chat lands on the same notice and returns.
  await page.goto("/chatbot");
  await expect(page.getByText(/^AI 메이트는 더 안전하게/)).toBeVisible();
  await page.getByRole("button", { name: "확인", exact: true }).click();
  await expect(page).toHaveURL(/\/home$/);
});

test("start screen: no sign-up, policy links at the bottom, and the public deletion page explains device storage", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByRole("button", { name: "고정지출·저축까지 설정하기", exact: true })).toBeVisible();
  for (const name of ["카카오 로그인", "Google 계정으로 로그인", "이메일로 로그인"])
    await expect(page.getByRole("button", { name, exact: true })).toHaveCount(0);
  await expect(page.getByText(/기록은 이 기기에만 저장돼요/)).toBeVisible();
  await expect(page.getByText(/시작하면 이용약관과 개인정보처리방침에 동의하는 것으로 봐요/)).toBeVisible();
  const terms = page.getByRole("link", { name: "이용약관", exact: true });
  const privacy = page.getByRole("link", { name: "개인정보처리방침", exact: true });
  expect(Math.abs((await terms.boundingBox())!.y - (await privacy.boundingBox())!.y)).toBeLessThan(2);
  expect((await privacy.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await page.screenshot({ path: "test-results/start-390.png", fullPage: true });
  await privacy.click();
  await expect(page).toHaveURL(/\/privacy$/);
  await page.goto("/delete-account");
  await expect(page.getByText("텅장관리 기록은 각 기기에만 저장돼요", { exact: true })).toBeVisible();
  await page.goto("/support");
  const { exp } = getConfig(process.cwd());
  await expect(page.getByText(`앱 버전 ${exp.version}`, { exact: true })).toBeVisible();
  await page.goto("/");
  await expect(page.getByText("시연 보기", { exact: true })).toHaveCount(0);
});

test("the privacy policy and terms pages show the approved text in docs/play-store", async ({ page }) => {
  const fs = await import("node:fs/promises");
  for (const [route, file] of [
    ["/privacy", "privacy-policy.md"],
    ["/terms", "terms.md"],
  ] as const) {
    const source = await fs.readFile(`../docs/play-store/${file}`, "utf8");
    const body = source.replace(/\r/g, "").split("\n---\n")[1].trim();
    await page.goto(route);
    // Read the page only after it has rendered (an empty body was read once right after load).
    await expect(page.getByText(/^텅장관리 (개인정보처리방침|서비스 이용약관)$/)).toBeVisible();
    const text = await page.locator("body").innerText();
    for (const line of body.split("\n").filter((x) => x.trim() && !/^\|[-| ]+\|$/.test(x))) {
      if (line.startsWith("|")) {
        for (const cell of line.split("|").slice(1, -1)) expect(text).toContain(cell.trim());
      } else expect(text).toContain(line.replace(/^## /, "").replace(/\*\*/g, ""));
    }
  }
});

test("a new device sees the home guide once after the start gift", async ({
  page,
}) => {
  await start(page);
  await page.getByLabel("생활비 잔액 (원)", { exact: true }).fill("1000000");
  for (let i = 0; i < 3; i++)
    await page.getByRole("button", { name: "다음", exact: true }).click();
  await page.getByRole("button", { name: "완료", exact: true }).click();
  await page.getByRole("button", { name: "홈으로", exact: true }).click();
  await expect(page).toHaveURL(/\/home$/);
  // 가이드는 시작 선물 안내가 닫힌 뒤에 뜬다
  const first = page.getByRole("heading", {
    name: "+ 버튼으로 거래를 기록해요",
    exact: true,
  });
  await expect(
    page.getByRole("heading", { name: "시작 선물 500코인" }),
  ).toBeVisible();
  await expect(first).toHaveCount(0);
  await page.getByRole("button", { name: "확인", exact: true }).click();
  await expect(first).toBeVisible();
  await expect(
    page.getByRole("button", { name: "이전", exact: true }),
  ).toBeDisabled();
  await expect(page.locator("circle#home-guide-highlight")).toHaveCount(1);
  await expect(
    page.getByText("카드 결제 자동 기록도 지원해요.", { exact: false }),
  ).toBeVisible();
  // 실제 버튼·카드를 차례로 비춘다: + 버튼 → 오늘 쓸 수 있는 돈 → 캐릭터 → … → 하단 탭(마이)
  await page.getByRole("button", { name: "다음", exact: true }).click();
  await page.getByRole("button", { name: "이전", exact: true }).click();
  await expect(first).toBeVisible();
  await page.getByRole("button", { name: "다음", exact: true }).click();
  await page.getByRole("button", { name: "다음", exact: true }).click();
  await expect(
    page.getByRole("heading", {
      name: "캐릭터를 누르면 상점을 볼 수 있어요",
      exact: true,
    }),
  ).toBeVisible();
  const startButton = page.getByRole("button", {
    name: "시작하기",
    exact: true,
  });
  // 단계를 넘기면 다음 자리를 재는 동안 설명 카드가 잠깐 빠지므로, 버튼이 다시 보일 때까지 기다린다
  const stepButton = page.getByRole("button", { name: /^(다음|시작하기)$/ });
  await expect(page.getByText("3 / 10", { exact: true })).toBeVisible();
  for (let i = 0; i < 15; i++) {
    await expect(stepButton).toBeVisible();
    await expect(
      page.getByRole("heading", { name: /^(내역|분석)$/, exact: true }),
    ).toHaveCount(0);
    if (await page.getByRole("heading", { name: "마이", exact: true }).isVisible()) break;
    await stepButton.click();
  }
  await expect(
    page.getByRole("heading", { name: "마이", exact: true }),
  ).toBeVisible();
  await expect(startButton).toHaveCount(0);
  await page.getByRole("button", { name: "다음", exact: true }).click();
  await expect(page.getByRole("heading", { name: "카드 결제 알림을 자동으로 기록해요", exact: true })).toBeVisible();
  await expect(page.getByText(/동의하고 알림 접근을 허용하면 켜져요/)).toBeVisible();
  await expect(page.getByText("9 / 10", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "다음", exact: true }).click();
  const budgetGuide = page.getByRole("heading", { name: "알림창에서 오늘 남은 예산을 봐요", exact: true });
  await expect(budgetGuide).toBeVisible();
  await expect(page.getByText(/기본은 꺼져 있고, 직접 켤 때 알림 권한을 요청해요/)).toBeVisible();
  await expect(page.getByText("10 / 10", { exact: true })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("guide-budget-notification.png"), animations: "disabled" });
  await page.getByRole("button", { name: "이전", exact: true }).click();
  await expect(page.getByRole("heading", { name: "카드 결제 알림을 자동으로 기록해요", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "다음", exact: true }).click();
  await expect(budgetGuide).toBeVisible();
  await startButton.click();
  await expect(first).toHaveCount(0);
  // 다시 홈에 와도 반복하지 않는다
  await page.reload();
  await expect(page.getByRole("button", { name: "거래 추가" })).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(first).toHaveCount(0);
  // 마이에서 다시 볼 수 있다
  await page.setViewportSize({ width: 390, height: 600 });
  const homeContent = page.getByLabel("홈 내용", { exact: true });
  await homeContent.evaluate((node) => {
    node.scrollTop = node.scrollHeight;
  });
  await expect
    .poll(() => homeContent.evaluate((node) => node.scrollTop))
    .toBeGreaterThan(0);
  await page.getByRole("tab", { name: "마이", exact: true }).click();
  await page
    .getByRole("button", { name: "사용 가이드", exact: true })
    .click();
  await expect(page).toHaveURL(/\/home$/);
  await expect(first).toBeVisible();
  await expect
    .poll(() => homeContent.evaluate((node) => node.scrollTop))
    .toBe(0);
  await page.screenshot({
    path: test.info().outputPath("guide-replay.png"),
    animations: "disabled",
  });
  await page.getByRole("button", { name: "건너뛰기", exact: true }).click();
  await expect(first).toHaveCount(0);
});

test("re-entering the balance in settings does not subtract earlier spending again", async ({
  page,
}) => {
  await start(page);
  await page.getByLabel("생활비 잔액 (원)", { exact: true }).fill("1000000");
  // 잔액 다음 단계: 수입 → 고정지출 → 매달 저축할 돈
  for (let i = 0; i < 3; i++)
    await page.getByRole("button", { name: "다음", exact: true }).click();
  await page.getByRole("button", { name: "완료", exact: true }).click();
  await page.getByRole("button", { name: "홈으로", exact: true }).click();
  await expect(page).toHaveURL(/\/home$/);
  await closeGift(page);
  await page.getByRole("button", { name: "거래 추가", exact: true }).click();
  await page.getByLabel("금액", { exact: true }).fill("100000");
  await page.getByRole("radio", { name: "생활", exact: true }).click();
  await page.getByLabel("어디에 썼나요?", { exact: true }).fill("장보기");
  await page.getByRole("button", { name: SAVE }).click();
  await expect(page).toHaveURL(/\/home$/);
  expect(await estimated(page)).toBe(900000);
  // The bank now shows 900,000. Re-enter only the balance, without touching the time.
  await page.getByRole("tab", { name: "마이", exact: true }).click();
  await page
    .getByRole("button", { name: "예산 설정", exact: true })
    .click();
  await expect(page).toHaveURL(/\/budget\/settings$/);
  const balance = page.getByRole("textbox", {
    name: "생활비 잔액 (원)",
    exact: true,
  });
  // #500: the field shows today's estimate (same as home), not the last typed 1,000,000
  await expect(balance).toHaveValue("900,000");
  await balance.fill("900000");
  await page.getByRole("button", { name: "저장하기", exact: true }).click();
  await expect(page).toHaveURL(/\/my$/);
  expect(await estimated(page)).toBe(900000);
});

test("budget settings show the current estimate and keep the saved balance time when only other values change (#500)", async ({
  page,
}) => {
  await start(page);
  await page.getByLabel("생활비 잔액 (원)", { exact: true }).fill("70000");
  for (let i = 0; i < 3; i++)
    await page.getByRole("button", { name: "다음", exact: true }).click();
  await page.getByRole("button", { name: "완료", exact: true }).click();
  await page.getByRole("button", { name: "홈으로", exact: true }).click();
  await expect(page).toHaveURL(/\/home$/);
  await closeGift(page);
  const spend = async (amount: string) => {
    await page.getByRole("button", { name: "거래 추가", exact: true }).click();
    await page.getByLabel("금액", { exact: true }).fill(amount);
    await page.getByRole("radio", { name: "생활", exact: true }).click();
    await page.getByLabel("어디에 썼나요?", { exact: true }).fill("장보기");
    await page.getByRole("button", { name: SAVE }).click();
    await expect(page).toHaveURL(/\/home$/);
  };
  await spend("15000");
  expect(await estimated(page)).toBe(55000);
  const before = await savedSettings(page);
  const open = async () => {
    await page.getByRole("tab", { name: "마이", exact: true }).click();
    await page.getByRole("button", { name: "예산 설정", exact: true }).click();
    await expect(page).toHaveURL(/\/budget\/settings$/);
    return page.getByRole("textbox", { name: "생활비 잔액 (원)", exact: true });
  };
  let balance = await open();
  await expect(balance).toHaveValue("55,000");
  await expect(page.getByText("입력한 잔액과 기록으로 추정한 지금 잔액이에요").last()).toBeVisible();
  // Change only the payday: the saved 70,000 and its time are sent back untouched, so 15,000 is not taken twice.
  await page.getByRole("button", { name: /^수입일 선택, / }).click();
  await page.getByRole("button", { name: "10일", exact: true }).click();
  await page.getByRole("button", { name: "10일로 정하기", exact: true }).click();
  await page.getByRole("button", { name: "저장하기", exact: true }).click();
  await expect(page).toHaveURL(/\/my$/);
  const after = await savedSettings(page);
  expect(after.balance).toBe(before.balance);
  expect(after.balanceAt).toBe(before.balanceAt);
  expect(after.payday).toBe(10);
  expect(await estimated(page)).toBe(55000);
  // Re-entering shows the same estimate again.
  balance = await open();
  await expect(balance).toHaveValue("55,000");
  await page.goto("/home");

  // Overspent: the estimate goes below zero. The field is left empty, the note shows the estimate,
  // and saving another value still works with the old balance and time.
  await spend("80000");
  expect(await estimated(page)).toBe(-25000);
  balance = await open();
  await expect(balance).toHaveValue("");
  await expect(page.getByText(/추정한 지금 잔액이 -25,000원이에요/).last()).toBeVisible();
  await page.getByLabel("예정 수입액 (원)", { exact: true }).last().fill("2000000");
  await page.getByRole("button", { name: "저장하기", exact: true }).click();
  await expect(page).toHaveURL(/\/my$/);
  const negative = await savedSettings(page);
  expect(negative.balance).toBe(before.balance);
  expect(negative.balanceAt).toBe(before.balanceAt);
  expect(await estimated(page)).toBe(-25000);

  // Correcting the balance explicitly starts a new base time: later records count from there.
  balance = await open();
  await balance.fill("30000");
  await page.getByRole("button", { name: "저장하기", exact: true }).click();
  await expect(page).toHaveURL(/\/my$/);
  expect(await estimated(page)).toBe(30000);
  await spend("5000");
  expect(await estimated(page)).toBe(25000);
  balance = await open();
  await expect(balance).toHaveValue("25,000");
});

test("onboarding has five steps: balance with savings, income with card bills, and quick fixed-expense chips", async ({
  page,
}) => {
  const blue = "rgb(0, 70, 255)";
  const grey = "rgb(237, 240, 245)";
  const background = (locator: Locator) =>
    locator.evaluate((node) => getComputedStyle(node).backgroundColor);
  await start(page);
  await expect(page.getByText("예산 설정하기", { exact: true })).toBeVisible();
  await expect(
    page.getByText("통장의 지금 잔액과 모아둔 돈을 적어주세요", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.getByText("1/5", { exact: true })).toBeVisible();
  await page.getByLabel("생활비 잔액 (원)", { exact: true }).fill("1000000");
  await page.getByLabel("모아둔 돈 (원)", { exact: true }).fill("500000");
  await page.getByRole("button", { name: "다음", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "수입일 선택, 31일", exact: true }),
  ).toBeVisible();
  await expect(page.getByText(/지금 잔액에 더하지 않아요/)).toHaveCount(0);
  await page.getByLabel("카드 미결제액 (원)", { exact: true }).fill("30000");
  await page.getByRole("button", { name: "다음", exact: true }).click();
  const chip = page.getByRole("button", { name: "월세 추가", exact: true });
  await expect(page.getByText("3/5", { exact: true })).toBeVisible();
  expect(await background(chip)).toBe(grey);
  expect(
    await background(
      page.getByRole("button", { name: "거래내역서 PDF 등록", exact: true }),
    ),
  ).toBe(grey);
  await chip.click();
  expect(await background(chip)).toBe(blue);
  expect(
    await background(page.getByRole("button", { name: "확인", exact: true })),
  ).toBe(blue);
  await expect(
    page.getByRole("button", { name: "+ 고정지출 추가", exact: true }),
  ).toHaveCSS("opacity", "0.4");
  await page.getByRole("button", { name: "취소", exact: true }).click();
  expect(await background(chip)).toBe(grey);
  await page.getByRole("button", { name: "다음", exact: true }).click();
  await expect(
    page.getByText("매달 얼마씩 저축할까요?", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "완료", exact: true }).click();
  await expect(page).toHaveURL(/\/onboarding\/done$/);
  const settings = await savedSettings(page);
  expect(settings).toMatchObject({
    balance: 1000000,
    seedBase: 500000,
    cardUnpaid: 30000,
    payday: 31,
  });
});

test("budget settings edit every saved value on one screen, with the payday wheel and quick fixed-expense names", async ({
  page,
}) => {
  await start(page);
  await page.getByLabel("생활비 잔액 (원)", { exact: true }).fill("1000000");
  await page.getByRole("button", { name: "다음", exact: true }).click();
  // 처음 수입일 단계: 왼쪽 [매달 말일], 오른쪽 날짜 버튼은 기본 31일(말일)
  await expect(
    page.getByRole("button", { name: "수입일 선택, 31일", exact: true }),
  ).toBeVisible();
  for (let i = 0; i < 2; i++)
    await page.getByRole("button", { name: "다음", exact: true }).click();
  await page.getByRole("button", { name: "완료", exact: true }).click();
  await page.getByRole("button", { name: "홈으로", exact: true }).click();
  await expect(page).toHaveURL(/\/home$/);
  await closeGift(page);

  await page.getByRole("tab", { name: "마이", exact: true }).click();
  await page
    .getByRole("button", { name: "예산 설정", exact: true })
    .click();
  await expect(page).toHaveURL(/\/budget\/settings$/);
  // 저장된 값이 모두 한 화면에 순서대로 보인다
  for (const name of [
    "생활비 잔액",
    "매달 수입일",
    "예정 수입액",
    "고정지출",
    "카드 미결제액",
    "모아둔 돈",
    "매달 저축할 돈",
  ])
    await expect(
      page.getByRole("heading", { name, exact: true }),
    ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "수입일 선택, 31일", exact: true }),
  ).toBeVisible();

  // 휠에서 날짜를 고르고, 다시 [매달 말일]로 바꾼다
  await page.getByRole("button", { name: "수입일 선택, 31일" }).click();
  await page.getByRole("button", { name: "10일", exact: true }).click();
  await page
    .getByRole("button", { name: "10일로 정하기", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "수입일 선택, 10일", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "매달 말일", exact: true }).click();
  // 마친 온보딩 화면이 스택 아래에 남아 있어 맨 위 화면(마지막)을 본다
  await expect(
    page.getByText("매달 말일에 맞춰 계산해요").last(),
  ).toBeVisible();

  // 빠른 추가: 이름이 채워진 항목이 열린다. [취소]는 추가 중인 항목을 없앤다
  await page.getByRole("button", { name: "전기세 추가", exact: true }).click();
  await expect(page.getByLabel("이름", { exact: true })).toHaveValue("전기세");
  await page.getByRole("button", { name: "취소", exact: true }).click();
  await expect(page.getByLabel("이름", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "월세 추가", exact: true }).click();
  await page.getByLabel("금액 (원)", { exact: true }).fill("700000");
  // 매달 나가는 날은 1~31 달력 창에서 고른다
  await page
    .getByRole("button", { name: "매달 나가는 날, 고르기", exact: true })
    .click();
  await page.getByRole("button", { name: "5일", exact: true }).click();
  await page.getByRole("button", { name: "5일로 정하기", exact: true }).click();
  await page.getByRole("button", { name: "확인", exact: true }).click();
  await expect(
    page.getByText("월세 · 700,000원 · 매달 5일", { exact: true }),
  ).toBeVisible();
  // 웹 스택에 가려진 온보딩 화면이 남아 있어 role로 보이는 칸만 찾는다
  await page
    .getByRole("textbox", { name: "카드 미결제액 (원)", exact: true })
    .fill("50000");
  await page.getByRole("button", { name: "저장하기", exact: true }).click();
  await expect(page).toHaveURL(/\/my$/);

  const settings = await savedSettings(page);
  expect(settings.payday).toBe(31);
  expect(settings.cardUnpaid).toBe(50000);
  const fixed = await rows<{ name: string; amount: number; day: number }>(page, "fixed");
  expect(fixed.map((x) => [x.name, x.amount, x.day])).toEqual([["월세", 700000, 5]]);
  // 다시 들어오면 고친 값이 그대로다
  await page
    .getByRole("button", { name: "예산 설정", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "수입일 선택, 31일", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("월세 · 700,000원 · 매달 5일", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("textbox", { name: "카드 미결제액 (원)", exact: true }),
  ).toHaveValue("50,000");
});

test("onboarding saves the money already set aside, and the payday prompt moves savings into seed money (pending answer fixed)", async ({
  page,
}) => {
  await start(page);
  await page.getByLabel("생활비 잔액 (원)", { exact: true }).fill("1000000");
  await page.getByLabel("모아둔 돈 (원)", { exact: true }).fill("500000");
  for (let i = 0; i < 3; i++)
    await page.getByRole("button", { name: "다음", exact: true }).click();
  await expect(
    page.getByText("매달 얼마씩 저축할까요?", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "+ 저축할 돈 추가", exact: true })
    .click();
  await page.getByLabel("이름", { exact: true }).fill("적금");
  await page.getByLabel("금액 (원)", { exact: true }).fill("300000");
  await page.getByRole("button", { name: "완료", exact: true }).click();
  await expect(page).toHaveURL(/\/onboarding\/done$/);
  expect((await savedSettings(page)).seedBase).toBe(500000);
  await page.getByRole("button", { name: "홈으로", exact: true }).click();
  await expect(page).toHaveURL(/\/home$/);
  await closeGift(page);
  await expect(
    page.getByLabel("모은 돈 500,000원", { exact: true }),
  ).toBeVisible();
  // The real prompt needs a finished pay cycle, so the rest runs on fixed answers; the POST body is what matters.
  await session(page);
  let posted: unknown;
  const pending = {
    cycleEnd: "2026-10-25",
    payday: "2026-10-26",
    goalAmount: 300000,
    allAmount: 950000,
  };
  await page.route("**/api/v1/budget/seed-money", (route) =>
    route.fulfill({
      json: {
        base: 500000,
        saved: posted ? 120000 : 0,
        // (fixed answer)
        total: posted ? 620000 : 500000,
        monthlyGoal: 300000,
        movable: 700000,
        pending: posted ? null : pending,
        entries: [],
      },
    }),
  );
  await page.route("**/api/v1/budget/seed-money/entries", (route) => {
    posted = route.request().postDataJSON();
    return route.fulfill({ status: 201, json: {} });
  });
  await page.goto("/home");
  await expect(
    page.getByText("이번 달 남은 생활비를 모은 돈에 반영할까요?", { exact: true }),
  ).toBeVisible();
  // The modal opens with the monthly goal picked; amounts come from the server as-is.
  await expect(
    page.getByRole("radio", { name: "매달 저축할 돈 300,000원", exact: true }),
  ).toHaveAttribute("aria-checked", "true");
  await expect(
    page.getByRole("radio", {
      name: "실제로 모은 돈 전부 950,000원",
      exact: true,
    }),
  ).toBeVisible();
  await page.screenshot({ path: "test-results/service-seed-prompt.png" });
  // "Later" closes it for now; a reload brings it back while the cycle is still pending.
  await page.getByRole("button", { name: "나중에", exact: true }).click();
  await expect(
    page.getByText("이번 달 남은 생활비를 모은 돈에 반영할까요?", { exact: true }),
  ).toBeHidden();
  await page.reload();
  await page.getByRole("radio", { name: "직접 입력", exact: true }).click();
  await page.getByLabel("반영할 금액 (원)", { exact: true }).fill("120000");
  await page.getByRole("button", { name: "반영하기", exact: true }).click();
  await expect(
    page.getByLabel("모은 돈 620,000원", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("이번 달 남은 생활비를 모은 돈에 반영할까요?", { exact: true }),
  ).toBeHidden();
  expect(posted).toEqual({
    cycleEnd: "2026-10-25",
    choice: "MANUAL",
    amount: 120000,
  });
  await page.screenshot({
    path: "test-results/service-seed-money.png",
    fullPage: true,
  });
});

test("seed money card: + sends money from the current budget, the card opens the history with an edit button at the bottom", async ({
  page,
}) => {
  await start(page);
  await page.getByLabel("생활비 잔액 (원)", { exact: true }).fill("1000000");
  await page.getByLabel("모아둔 돈 (원)", { exact: true }).fill("500000");
  for (let i = 0; i < 3; i++)
    await page.getByRole("button", { name: "다음", exact: true }).click();
  await page
    .getByRole("button", { name: "+ 저축할 돈 추가", exact: true })
    .click();
  await page.getByLabel("이름", { exact: true }).fill("적금");
  await page.getByLabel("금액 (원)", { exact: true }).fill("300000");
  await page.getByRole("button", { name: "완료", exact: true }).click();
  await page.getByRole("button", { name: "홈으로", exact: true }).click();
  await expect(page).toHaveURL(/\/home$/);
  await closeGift(page);
  await expect(
    page.getByLabel("모은 돈 500,000원", { exact: true }),
  ).toBeVisible();

  // [+] sends money from the current budget at any time; more than the spendable money is refused in the window.
  await page
    .getByRole("button", { name: "저축 기록 추가", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "저축 기록 추가", exact: true }),
  ).toBeVisible();
  await page.getByLabel("저축할 금액 (원)", { exact: true }).fill("99999999");
  await expect(
    page.getByText(/저축할 수 있는 돈\(.*\)보다 많아요/),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "저축 기록하기", exact: true }),
  ).toBeDisabled();
  await page.getByLabel("저축할 금액 (원)", { exact: true }).fill("100000");
  await page.getByRole("button", { name: "저축 기록하기", exact: true }).click();
  await expect(
    page.getByLabel("모은 돈 600,000원", { exact: true }),
  ).toBeVisible();

  // Edit the full amount, including prior transfers, without changing the living-expense balance.
  await page
    .getByRole("button", { name: "저축 기록 보기", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "저축 기록", exact: true }),
  ).toBeVisible();
  await expect(page.getByText(/ · 바로 보냄$/)).toBeVisible();
  await page
    .getByRole("button", { name: "모은 돈 수정", exact: true })
    .click();
  const edit = page.getByRole("dialog").filter({ hasText: "모은 돈 수정" });
  const beforeEdit = await estimatedOnSettings(page);
  await edit
    .getByLabel("지금까지 모은 돈 (원)", { exact: true })
    .fill("200000");
  await edit.getByRole("button", { name: "저장", exact: true }).click();
  await expect(
    page.getByLabel("모은 돈 200,000원", { exact: true }),
  ).toBeVisible();
  expect(await estimatedOnSettings(page)).toBe(beforeEdit);
  expect((await savedSettings(page)).seedBase).toBe(500000);
});

