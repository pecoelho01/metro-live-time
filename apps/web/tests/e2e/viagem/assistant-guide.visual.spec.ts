import { expect, test } from "../fixtures/test";
import { expectNoHorizontalScroll, expectTargetsOfMinimumSize } from "../helpers/layout";
import { SCREENSHOT_TAG, waitForStableRender } from "../helpers/visual";

const NETWORKS = ["lisboa", "porto"];

test.describe("guia do assistente de IA (aspeto)", () => {
  for (const network of NETWORKS) {
    test(`guia (${network})`, { tag: SCREENSHOT_TAG }, async ({ page }) => {
      await page.goto(`/${network}/viagem`);
      await waitForStableRender(page);

      await expect(page).toHaveScreenshot(`assistant-guide-${network}.png`, { fullPage: true });
    });

    test(`cabe no ecrã sem scroll horizontal nos dois separadores (${network})`, async ({ page, isMobile }) => {
      await page.goto(`/${network}/viagem`);
      await waitForStableRender(page);

      for (const assistant of ["ChatGPT", "Claude"]) {
        await page.getByRole("tab", { name: assistant }).click();
        await expectNoHorizontalScroll(page);
        await expectTargetsOfMinimumSize(page.locator("#journeyView"), isMobile);
      }
    });
  }
});
