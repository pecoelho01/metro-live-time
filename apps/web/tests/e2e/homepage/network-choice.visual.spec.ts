import { expect, test } from "../fixtures/test";
import { expectNoHorizontalScroll, expectTargetsOfMinimumSize } from "../helpers/layout";
import { SCREENSHOT_TAG, waitForStableRender } from "../helpers/visual";

test.describe("escolha da rede (aspeto)", () => {
  test("escolha da rede", { tag: SCREENSHOT_TAG }, async ({ page }) => {
    await page.goto("/");
    await waitForStableRender(page);

    await expect(page).toHaveScreenshot("network-choice.png", { fullPage: true });
  });

  test("cabe no ecrã sem scroll horizontal", async ({ page }) => {
    await page.goto("/");

    await expectNoHorizontalScroll(page);
  });

  test("alvos com o tamanho mínimo", async ({ page, isMobile }) => {
    await page.goto("/");

    await expectTargetsOfMinimumSize(page.locator("#networkChoice"), isMobile);
  });
});
