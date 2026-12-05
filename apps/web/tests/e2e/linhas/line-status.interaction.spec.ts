import { expect, test } from "../fixtures/test";

test.describe("estado das linhas", () => {
  test("recolhe e volta a abrir o histórico de uma linha", async ({ page }) => {
    await page.goto("/lisboa/linhas");
    const amarelaCard = page.locator("article.status-card").filter({ hasText: "Linha Amarela" });
    const amarelaToggle = amarelaCard.locator(".status-card__toggle");
    await expect(amarelaToggle).toHaveAttribute("aria-expanded", "true");

    await amarelaToggle.click();
    await expect(amarelaToggle).toHaveAttribute("aria-expanded", "false");
    await expect(amarelaCard.locator(".status-history")).toBeHidden();

    await amarelaToggle.click();
    await expect(amarelaCard.locator(".status-history")).toBeVisible();
  });

  test("Atualizar volta a pedir o estado da rede", async ({ page }) => {
    await page.goto("/lisboa/linhas");
    await expect(page.getByText("Operacional").first()).toBeVisible();

    const statusRequest = page.waitForRequest("**/api/status");
    await page.getByRole("button", { name: "Atualizar" }).click();

    await statusRequest;
  });

  test("os alertas por linha ficam bloqueados até ativar as notificações", async ({ page }) => {
    await page.goto("/lisboa/linhas");

    const alertButton = page.getByRole("button", { name: /alertas da Linha Azul/ });
    await expect(alertButton).toBeDisabled();
    await expect(alertButton).toHaveAccessibleName(
      "Ativa as notificações nas Definições para receber alertas da Linha Azul",
    );
  });
});
