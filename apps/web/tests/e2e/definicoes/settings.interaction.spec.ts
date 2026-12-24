import { expect, test } from "../fixtures/test";

test.describe("definições", () => {
  test("as linhas só podem ser escolhidas depois de ativar as notificações", async ({ page }) => {
    await page.goto("/lisboa/definicoes");

    await expect(page.getByRole("switch")).toHaveAttribute("aria-checked", "false");
    await expect(page.getByRole("button", { name: /Linha Azul/ })).toBeDisabled();
    await expect(page.getByText("Ativa primeiro as notificações para escolher linhas.")).toBeVisible();
  });

  test("abre as definições a partir do menu", { tag: "@todos-dispositivos" }, async ({ page }) => {
    await page.goto("/lisboa");

    await page.getByRole("link", { name: "Definições" }).filter({ visible: true }).click();

    await expect(page).toHaveURL(/\/lisboa\/definicoes$/);
    await expect(page.getByRole("heading", { name: "Definições" })).toBeVisible();
  });
});
