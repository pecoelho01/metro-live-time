import { expect, test } from "../fixtures/test";
import { mapTrains, openTrainDetailsWithKeyboard } from "../helpers/map";
import { expectNoHorizontalScroll } from "../helpers/layout";
import { SCREENSHOT_TAG, waitForStableRender } from "../helpers/visual";

test.describe("mapa da rede (aspeto)", () => {
  test("mapa com comboios", { tag: SCREENSHOT_TAG }, async ({ page }) => {
    await page.goto("/lisboa/mapa");
    await expect(mapTrains(page)).toHaveCount(12);
    await expect(page.locator(".map-elevator-metric")).toContainText("4/5");
    await waitForStableRender(page);

    // Sem fullPage: o SVG do mapa fica cortado nas capturas de página inteira. Os mosaicos do OpenStreetMap
    // são pedidos externos e ficam bloqueados, por isso o fundo do mapa aparece liso.
    await expect(page).toHaveScreenshot("map.png");
  });

  test("detalhes de um comboio", { tag: SCREENSHOT_TAG }, async ({ page }) => {
    await page.goto("/lisboa/mapa");
    await openTrainDetailsWithKeyboard(page);
    await waitForStableRender(page);

    await expect(page.locator(".network-map")).toHaveScreenshot("map-train-details.png");
  });

  test("cabe no ecrã sem scroll horizontal", async ({ page }) => {
    await page.goto("/lisboa/mapa");
    await expect(mapTrains(page)).toHaveCount(12);
    await waitForStableRender(page);

    await expectNoHorizontalScroll(page);
  });
});
