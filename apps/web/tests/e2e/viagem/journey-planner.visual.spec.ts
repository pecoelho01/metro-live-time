import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/test";
import { destinationOptions, planJourneyToOceanario, PLANNER_MAINTENANCE_REASON } from "../helpers/journey";
import { expectNoHorizontalScroll } from "../helpers/layout";
import { SCREENSHOT_TAG, waitForStableRender } from "../helpers/visual";

/** A saída recomendada e os tempos reais da partida chegam em pedidos separados. */
async function waitForJourneyData(page: Page) {
  await expect(page.locator(".journey-access")).toContainText("Saída principal");
  await expect(page.locator(".journey-upcoming-trains").first()).toContainText("Tempo real");
}

test.describe("planeador de viagem (aspeto)", () => {
  test.skip(true, PLANNER_MAINTENANCE_REASON);

  test("viagem com transbordo", { tag: SCREENSHOT_TAG }, async ({ page }) => {
    await planJourneyToOceanario(page);
    await waitForJourneyData(page);
    await waitForStableRender(page);

    await expect(page).toHaveScreenshot("journey-result.png", { fullPage: true });
  });

  test("sugestões de destino", { tag: SCREENSHOT_TAG }, async ({ page }) => {
    await page.goto("/lisboa/viagem");
    await page.getByRole("combobox", { name: "Para onde vais?" }).fill("Oceanário");
    await expect(destinationOptions(page).getByRole("option", { name: /Oceanário de Lisboa/ })).toBeVisible();
    await waitForStableRender(page);

    await expect(page.locator(".journey-panel")).toHaveScreenshot("destination-suggestions.png");
  });

  test("resultado cabe no ecrã sem scroll horizontal", async ({ page }) => {
    await planJourneyToOceanario(page);
    await waitForJourneyData(page);
    await waitForStableRender(page);

    await expectNoHorizontalScroll(page);
  });
});
