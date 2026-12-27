import { test, expect } from "@playwright/test";
import { closeGift, onboard, rows } from "./helpers";

test("weekday allocation: a new user cannot use the record preset, picks a preset, drags a bar and the home follows the saved weights", async ({
  page,
}) => {
  await onboard(page);
  await closeGift(page);
  await expect(page.getByText("기본 배분", { exact: true })).toBeVisible();
  await page
    .getByRole("button", { name: "요일별 배분 바꾸기", exact: true })
    .click();
  await expect(page).toHaveURL(/\/budget\/day-weights$/);

  // No recorded spending yet: the record preset says what is missing and cannot be picked.
  await expect(
    page.getByText(/지출을 기록한 날이 7일 더 있으면 쓸 수 있어요/),
  ).toBeVisible();
  const record = page.getByRole("radio", { name: "내 기록 기준", exact: true });
  await expect(record).toBeDisabled();
  await record.click({ force: true });
  await expect(
    page.getByRole("radio", { name: "기본 배분", exact: true }),
  ).toBeChecked();
  const save = page.getByRole("button", { name: "저장", exact: true });
  await expect(save).toBeDisabled();

  await page.getByRole("radio", { name: "주말 넉넉히", exact: true }).click();
  await expect(
    page.getByRole("radio", { name: "주말 넉넉히", exact: true }),
  ).toBeChecked();

  // Drag Wednesday's bar to the top: the weights become a custom allocation.
  const wednesday = page.getByRole("slider", { name: "수요일 비중" });
  const box = (await wednesday.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height - 4);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + 2, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByRole("radio", { checked: true })).toHaveCount(0);
  await expect(save).toBeEnabled();
  await save.click();

  await expect(page).toHaveURL(/\/home$/);
  await expect(page.getByText("직접 조정", { exact: true })).toBeVisible();
  const settings = (await rows<{ dayPreset?: string; dayWeights?: number[] }>(page, "single")).find((r) => "dayPreset" in r)!;
  expect(settings.dayPreset).toBe("CUSTOM");
  // Wednesday got the largest weight, so it gets the largest share of the week.
  expect(settings.dayWeights![2]).toBe(Math.max(...settings.dayWeights!));
});
