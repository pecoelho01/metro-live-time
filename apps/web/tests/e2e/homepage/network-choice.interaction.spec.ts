import { expect, test } from "../fixtures/test";

test.describe("escolha da rede", () => {
  test("abre o início de Lisboa a partir da escolha da rede", async ({ page }) => {
    await page.goto("/");

    await page.getByRole("link", { name: /Metro de Lisboa/ }).click();

    await expect(page).toHaveURL(/\/lisboa$/);
    await expect(page.getByRole("heading", { name: "Próximos metros" })).toBeVisible();
  });

  test("não permite escolher o Porto enquanto está em manutenção", async ({ page }) => {
    await page.goto("/");

    await expect(page.getByRole("button", { name: /Metro do Porto/ })).toBeDisabled();
  });
});
