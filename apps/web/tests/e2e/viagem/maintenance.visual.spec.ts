import { expect, test } from "../fixtures/test";
import { expectNoHorizontalScroll } from "../helpers/layout";

test.describe("viagem em manutenção (aspeto)", () => {
  test("o aviso cabe no ecrã sem scroll horizontal", async ({ page }) => {
    await page.goto("/lisboa/viagem");
    await expect(page.getByRole("heading", { name: "Em manutenção", exact: true })).toBeVisible();

    await expectNoHorizontalScroll(page);
  });
});
