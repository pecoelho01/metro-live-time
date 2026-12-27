import type { Locator } from "@playwright/test";
import { expect, test } from "../fixtures/test";
import { expectNoHorizontalScroll, expectTargetsOfMinimumSize } from "../helpers/layout";
import { waitForStableRender } from "../helpers/visual";
import { openWithLostNotifications, pushLossNotice } from "../helpers/web-push";

async function expectNoOverlap(firstElement: Locator, secondElement: Locator) {
  const firstBox = await firstElement.boundingBox();
  const secondBox = await secondElement.boundingBox();
  if (!firstBox || !secondBox) throw new Error("Os dois elementos têm de estar visíveis para comparar as posições.");

  const isOverlapping = firstBox.x < secondBox.x + secondBox.width
    && secondBox.x < firstBox.x + firstBox.width
    && firstBox.y < secondBox.y + secondBox.height
    && secondBox.y < firstBox.y + firstBox.height;
  expect(isOverlapping).toBe(false);
}

test.describe("aviso de notificações desativadas (aspeto)", () => {
  for (const permission of ["granted", "denied"] as const) {
    test(`cabe na página das linhas com a permissão ${permission}`, async ({ page, isMobile }) => {
      await openWithLostNotifications(page, "/lisboa/linhas", { permission });
      await waitForStableRender(page);

      await expectNoHorizontalScroll(page);
      await expectTargetsOfMinimumSize(pushLossNotice(page), isMobile);
    });
  }

  test("não tapa o cabeçalho, o menu nem os controlos do mapa", async ({ page }) => {
    await openWithLostNotifications(page, "/lisboa/mapa", { permission: "granted" });
    const zoomControls = page.getByRole("group", { name: "Zoom do mapa" });
    await expect(zoomControls).toBeVisible();
    await waitForStableRender(page);

    await expectNoHorizontalScroll(page);
    await expectNoOverlap(pushLossNotice(page), page.getByRole("navigation", { name: "Menu principal" }));
    await expectNoOverlap(pushLossNotice(page), zoomControls);
    await expectNoOverlap(pushLossNotice(page), page.locator(".network-map__filters"));
    // Em ecrãs largos, como o iPad, o cabeçalho faz parte do menu principal e este fica escondido.
    const mobileHeader = page.locator(".mobile-app-header");
    if (await mobileHeader.isVisible()) await expectNoOverlap(pushLossNotice(page), mobileHeader);
  });
});
