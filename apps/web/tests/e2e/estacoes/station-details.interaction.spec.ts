import { expect, test } from "../fixtures/test";

const MARQUES_DE_POMBAL_PATH = "/lisboa/estacoes/marques-de-pombal";
// Abaixo de 760 px (breakpoint mobile) o resumo com atalhos é escondido e ficam só os separadores.
const QUICK_FACTS_MINIMUM_WIDTH_PX = 761;

test.describe("detalhes da estação", () => {
  test("abre nos tempos e alterna entre os separadores", { tag: "@todos-dispositivos" }, async ({ page }) => {
    await page.goto(MARQUES_DE_POMBAL_PATH);
    const tabs = page.getByRole("tablist", { name: "Informação da estação" });

    await expect(tabs.getByRole("tab", { name: "Tempos" })).toHaveAttribute("aria-selected", "true");

    await tabs.getByRole("tab", { name: "Localização" }).click();
    await expect(page.getByTitle("Mapa da estação Marquês de Pombal")).toBeAttached();
    await expect(page.getByRole("link", { name: "Abrir no Google Maps" }))
      .toHaveAttribute("href", /^https:\/\/www\.google\.com\/maps\/search\/\?/);

    await tabs.getByRole("tab", { name: "Acessibilidade" }).click();
    await expect(page.getByRole("tabpanel")).toContainText("1 de 2 elevadores operacionais");
  });

  test("os atalhos do resumo abrem o separador correspondente", { tag: "@todos-dispositivos" }, async ({ page, viewport }) => {
    test.skip((viewport?.width ?? 0) < QUICK_FACTS_MINIMUM_WIDTH_PX, "O resumo da estação não existe em mobile.");
    await page.goto(MARQUES_DE_POMBAL_PATH);

    await page.getByRole("button", { name: "Ver detalhes de acessibilidade" }).click();
    await expect(page.getByRole("tab", { name: "Acessibilidade" })).toHaveAttribute("aria-selected", "true");

    // O resumo com os atalhos só aparece no separador de tempos.
    await page.getByRole("tab", { name: "Tempos" }).click();
    await page.getByRole("button", { name: "Ver localização de Marquês de Pombal" }).click();
    await expect(page.getByRole("tab", { name: "Localização" })).toHaveAttribute("aria-selected", "true");
  });

  test("Atualizar volta a pedir os tempos da estação", async ({ page }) => {
    await page.goto(MARQUES_DE_POMBAL_PATH);
    await expect(page.locator("article.direction.live").first()).toBeVisible();

    const waitingRequest = page.waitForRequest("**/api/waiting/MP");
    await page.getByRole("button", { name: "Atualizar" }).click();

    await waitingRequest;
  });

  test("Seguir comboio abre o mapa com o comboio selecionado", async ({ page }) => {
    await page.goto(MARQUES_DE_POMBAL_PATH);

    await page.getByRole("link", { name: "Seguir comboio" }).first().click();

    await expect(page).toHaveURL(/\/lisboa\/mapa\?comboio=.+&estacao=MP$/);
    await expect(page.getByRole("complementary", { name: "Detalhes do metro" })).toBeVisible();
  });
});
