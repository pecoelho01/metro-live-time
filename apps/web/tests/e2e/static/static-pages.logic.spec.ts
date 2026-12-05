import { expect, test } from "../fixtures/test";

test.describe("páginas estáticas (dados)", () => {
  test("as páginas legais abrem a partir do planeador de viagem", async ({ page }) => {
    await page.goto("/lisboa/viagem");

    await page.getByRole("link", { name: "Privacidade" }).click();
    await expect(page.getByRole("heading", { name: "Política de privacidade" })).toBeVisible();

    await page.goBack();
    await page.getByRole("link", { name: "Termos" }).click();
    await expect(page.getByRole("heading", { name: "Termos de utilização" })).toBeVisible();
  });

  test("uma rede desconhecida mostra a página 404", async ({ page }) => {
    const response = await page.goto("/braga");

    expect(response?.status()).toBe(404);
    await expect(page.getByRole("link", { name: "Escolher uma rede" })).toHaveAttribute("href", "/");
  });
});
