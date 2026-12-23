import type { Page } from "@playwright/test";
import { mockInterruptedLines } from "../fixtures/api-mocks";
import { expect, test } from "../fixtures/test";
import { expectNoHorizontalScroll } from "../helpers/layout";
import { SCREENSHOT_TAG, waitForStableRender } from "../helpers/visual";

async function waitForLineStatus(page: Page) {
  await expect(page.locator(".line-status")).not.toContainText(/a consultar/i);
}

test.describe("estado das linhas (aspeto)", () => {
  test("linhas operacionais", { tag: SCREENSHOT_TAG }, async ({ page }) => {
    await page.goto("/lisboa/linhas");
    await expect(page.getByText("Operacional").first()).toBeVisible();
    await waitForLineStatus(page);
    await waitForStableRender(page);

    await expect(page).toHaveScreenshot("lines-operational.png", { fullPage: true });
  });

  test("linha com circulação interrompida", { tag: SCREENSHOT_TAG }, async ({ page }) => {
    await mockInterruptedLines(page, ["verde"]);
    await page.goto("/lisboa/linhas");
    await expect(page.getByText("Circulação interrompida")).toBeVisible();
    await waitForLineStatus(page);
    await waitForStableRender(page);

    await expect(page.locator(".line-status")).toHaveScreenshot("lines-disrupted.png");
  });

  test("cabe no ecrã sem scroll horizontal", async ({ page }) => {
    await page.goto("/lisboa/linhas");
    await waitForLineStatus(page);
    await waitForStableRender(page);

    await expectNoHorizontalScroll(page);
  });
});
