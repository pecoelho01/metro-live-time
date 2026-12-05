import { expect, test } from "../fixtures/test";
import { expectNoHorizontalScroll } from "../helpers/layout";
import { SCREENSHOT_TAG, waitForStableRender } from "../helpers/visual";

const STATIC_PAGES = [
  { name: "sobre", path: "/lisboa/sobre" },
  { name: "privacidade", path: "/privacidade" },
  { name: "termos", path: "/termos" },
  { name: "nao-encontrada", path: "/pagina-que-nao-existe" },
];

test.describe("páginas estáticas (aspeto)", () => {
  for (const staticPage of STATIC_PAGES) {
    test(`${staticPage.name}`, { tag: SCREENSHOT_TAG }, async ({ page }) => {
      await page.goto(staticPage.path);
      await waitForStableRender(page);

      await expect(page).toHaveScreenshot(`${staticPage.name}.png`, { fullPage: true });
    });

    test(`${staticPage.name} cabe no ecrã sem scroll horizontal`, async ({ page }) => {
      await page.goto(staticPage.path);
      await waitForStableRender(page);

      await expectNoHorizontalScroll(page);
    });
  }
});
