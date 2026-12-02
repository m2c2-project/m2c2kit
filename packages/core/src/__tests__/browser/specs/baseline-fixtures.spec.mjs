import { test, expect } from "@playwright/test";

test("All baseline fixtures render without runtime errors", async ({
  page,
}) => {
  test.slow();
  await page.goto("/?case=edge-top-to-top");
  await expect(page.locator("#layout-status")).toHaveText("Running");
  const cases = await page
    .locator("#layout-case option")
    .evaluateAll((options) =>
      options
        .filter((option) => option.textContent.includes("[Baseline]"))
        .map((option) => option.value),
    );
  for (const id of cases) {
    await page.goto(`/?case=${id}`);
    await expect(page.locator("#layout-status"), id).toHaveText("Running");
    await expect(page.locator("#layout-diagnostic"), id).toBeEmpty();
  }
});
