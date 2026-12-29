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
  test("na 404, a opção fica afastada do título e sem altura vazia", async ({ page }) => {
    await page.goto("/pagina-que-nao-existe");
    const option = page.getByRole("link", { name: "Escolher uma rede" });
    await expect(option).toBeVisible();
    await waitForStableRender(page);

    const titleBox = await page.getByRole("heading", { name: "Página não encontrada" }).boundingBox();
    const optionBox = await option.boundingBox();
    if (!titleBox || !optionBox) throw new Error("A 404 tem de mostrar o título e a opção.");
    const contentHeight = await option.evaluate((element) => {
      const style = getComputedStyle(element);
      const frame = [style.paddingTop, style.paddingBottom, style.borderTopWidth, style.borderBottomWidth]
        .reduce((total, size) => total + parseFloat(size), 0);
      return frame + (element.querySelector("strong")?.getBoundingClientRect().height ?? 0);
    });

    expect(optionBox.y - (titleBox.y + titleBox.height)).toBeGreaterThanOrEqual(16);
    expect(optionBox.height).toBeLessThanOrEqual(contentHeight + 2);
  });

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
