import { expect, test } from "../fixtures/test";
import { ancestorsClippingFocusRing } from "../helpers/focus";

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

  test("o foco por teclado vê-se no cartão da linha, sem ser cortado", async ({ page }) => {
    await page.goto("/lisboa/linhas");
    const lineToggle = page.locator(".status-card__toggle").first();

    // O Safari não foca botões com Tab por defeito; o focus() depois de uma tecla mantém o focus-visible.
    await page.keyboard.press("Shift");
    await lineToggle.focus();

    await expect(lineToggle).toHaveCSS("outline-style", "solid");
    expect(await ancestorsClippingFocusRing(lineToggle)).toEqual([]);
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
