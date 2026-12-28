import type { Page } from "@playwright/test";
import { mockApiFailure, mockInterruptedLines } from "../fixtures/api-mocks";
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

  test("cabe no ecrã sem scroll horizontal quando o histórico falha", async ({ page }) => {
    await mockApiFailure(page, "interruptions");
    await page.goto("/lisboa/linhas");
    await expect(page.getByText("Histórico indisponível")).toHaveCount(4);
    await waitForStableRender(page);

    await expectNoHorizontalScroll(page);
  });

  test("cabe no ecrã sem scroll horizontal quando o estado não foi atualizado", async ({ page }) => {
    await page.goto("/lisboa/linhas");
    await waitForLineStatus(page);
    await mockApiFailure(page, "status");
    await page.getByRole("button", { name: "Atualizar", exact: true }).click();
    await expect(page.getByText("Não foi possível atualizar. Este é o último estado conhecido.")).toBeVisible();
    await waitForStableRender(page);

    await expectNoHorizontalScroll(page);
  });
});
