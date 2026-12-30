import { expect, test } from "../fixtures/test";
import { mapTrains, openMap3D, openTrainDetailsWithKeyboard, trainDetails, waitForCameraToStop } from "../helpers/map";
import { expectNoHorizontalScroll } from "../helpers/layout";
import { SCREENSHOT_TAG, waitForStableRender } from "../helpers/visual";

test.describe("mapa da rede (aspeto)", () => {
  test("mapa com comboios", { tag: SCREENSHOT_TAG }, async ({ page }) => {
    // A câmara inicial mede os controlos: com a animação de entrada a meio, a rede ficava 1 a 2 px mais abaixo.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openMap3D(page);
    await expect(mapTrains(page)).toHaveCount(12);
    await expect(page.locator(".network-map__canvas")).toHaveAttribute("data-trains", "12");
    await expect(page.locator(".map-elevator-metric")).toContainText("4/5");
    await waitForStableRender(page);

    // O estilo do mapa é o dos testes, com mosaicos vazios, por isso o fundo aparece liso.
    await expect(page).toHaveScreenshot("map.png");
  });

  test("detalhes de um comboio", { tag: SCREENSHOT_TAG }, async ({ page }) => {
    // Com menos movimento, a câmara salta para o comboio em vez de deslizar.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openMap3D(page);
    await openTrainDetailsWithKeyboard(page);
    await expect(trainDetails(page)).toBeVisible();
    await waitForCameraToStop(page, 0.5);
    await expect(page.locator(".network-map__canvas")).toHaveAttribute("data-trains", "12");
    await waitForStableRender(page);

    await expect(page).toHaveScreenshot("map-train-details.png");
  });

  test("não tem scroll de página", async ({ page }) => {
    await openMap3D(page);

    const overflowHeight = await page.evaluate(() => {
      const root = document.documentElement;
      return root.scrollHeight - root.clientHeight;
    });

    expect(overflowHeight).toBeLessThanOrEqual(0);
  });

  test("cabe no ecrã sem scroll horizontal", async ({ page }) => {
    await openMap3D(page);
    await expect(mapTrains(page)).toHaveCount(12);
    await waitForStableRender(page);

    await expectNoHorizontalScroll(page);
  });
});
