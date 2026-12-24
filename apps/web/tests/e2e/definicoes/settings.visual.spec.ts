import { expect, test } from "../fixtures/test";
import { expectNoHorizontalScroll, expectTargetsOfMinimumSize } from "../helpers/layout";
import { SCREENSHOT_TAG, waitForStableRender } from "../helpers/visual";

test.describe("definições (aspeto)", () => {
  test("definições", { tag: SCREENSHOT_TAG }, async ({ page }) => {
    await page.goto("/lisboa/definicoes");
    await expect(page.getByText("A atualizar…")).toBeHidden();
    await waitForStableRender(page);

    // O texto sobre o suporte de Web Push muda com o browser, por isso fica fora da comparação.
    await expect(page).toHaveScreenshot("settings.png", {
      fullPage: true,
      mask: [page.locator(".settings-message"), page.locator(".settings-status dd").first()],
    });
  });

  test("cabe no ecrã sem scroll horizontal", async ({ page }) => {
    await page.goto("/lisboa/definicoes");
    await expect(page.getByText("A atualizar…")).toBeHidden();
    await waitForStableRender(page);

    await expectNoHorizontalScroll(page);
  });

  test("os controlos de aparência têm o tamanho mínimo", async ({ page, isMobile }) => {
    await page.goto("/lisboa/definicoes");
    await waitForStableRender(page);

    await expectTargetsOfMinimumSize(page.getByRole("region", { name: "Aparência" }), isMobile);
  });
});
