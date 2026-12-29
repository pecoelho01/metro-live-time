import { expect, test } from "../fixtures/test";
import { expectNoHorizontalScroll, expectTargetsOfMinimumSize } from "../helpers/layout";
import { SCREENSHOT_TAG, waitForStableRender } from "../helpers/visual";

const MARQUES_DE_POMBAL_PATH = "/lisboa/estacoes/marques-de-pombal";

test.describe("detalhes da estação (aspeto)", () => {
  test("acessibilidade com elevador avariado", { tag: SCREENSHOT_TAG }, async ({ page }) => {
    await page.goto(MARQUES_DE_POMBAL_PATH);
    await page.getByRole("tab", { name: "Acessibilidade" }).click();
    await expect(page.locator(".elevator-equipment__row").first()).toBeVisible();
    await waitForStableRender(page);

    await expect(page.locator(".station-details")).toHaveScreenshot("accessibility.png");
  });

  test("separador de localização", { tag: SCREENSHOT_TAG }, async ({ page }) => {
    await page.goto(MARQUES_DE_POMBAL_PATH);
    await page.getByRole("tab", { name: "Localização" }).click();
    await waitForStableRender(page);

    // O conteúdo do iframe do Google Maps é bloqueado nos testes; a captura valida a moldura e o link.
    await expect(page.locator(".station-details")).toHaveScreenshot("location.png");
  });

  test("separadores cabem no ecrã sem scroll horizontal", async ({ page }) => {
    await page.goto(MARQUES_DE_POMBAL_PATH);
    await expect(page.locator(".station-accessibility-overview")).toContainText("1 de 2 elevadores operacionais");

    for (const tabName of ["Localização", "Acessibilidade"]) {
      await page.getByRole("tab", { name: tabName }).click();
      await waitForStableRender(page);

      await expectNoHorizontalScroll(page);
    }
  });

  test("o resumo de acessibilidade não encosta à lista", async ({ page }) => {
    await page.goto(MARQUES_DE_POMBAL_PATH);
    await page.getByRole("tab", { name: "Acessibilidade" }).click();
    await expect(page.locator(".elevator-equipment__row").first()).toBeVisible();
    await waitForStableRender(page);

    const statusBox = await page.locator(".accessibility-status").boundingBox();
    const listBox = await page.locator(".accessibility-list").boundingBox();
    if (!statusBox || !listBox) throw new Error("O separador tem de mostrar o resumo e a lista.");

    expect(listBox.y - (statusBox.y + statusBox.height)).toBeGreaterThanOrEqual(8);
  });

  test("alvos dos separadores com o tamanho mínimo", async ({ page, isMobile }) => {
    await page.goto(MARQUES_DE_POMBAL_PATH);

    for (const [tabName, linkName] of [
      ["Localização", "Abrir no Google Maps"],
      ["Acessibilidade", "Consultar informação oficial"],
    ]) {
      await page.getByRole("tab", { name: tabName }).click();
      await expect(page.getByRole("link", { name: linkName })).toBeVisible();

      await expectTargetsOfMinimumSize(page.locator(".station-details"), isMobile);
    }
  });
});
