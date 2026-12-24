import type { Page } from "@playwright/test";
import { mockInterruptedLines } from "../fixtures/api-mocks";
import { lisbonFavoriteGroups, seedLocalStorage } from "../fixtures/storage";
import { expect, test } from "../fixtures/test";
import { expectNoHorizontalScroll, expectTargetsOfMinimumSize } from "../helpers/layout";
import { SCREENSHOT_TAG, waitForStableRender } from "../helpers/visual";

const MARQUES_DE_POMBAL_PATH = "/lisboa/estacoes/marques-de-pombal";
const FAVORITE_GROUPS = lisbonFavoriteGroups([
  { id: "my-favorites", name: "Os meus favoritos", stationCodes: ["MP"] },
  { id: "trabalho", name: "Trabalho", stationCodes: ["MP"] },
]);

async function waitForFavoriteTimes(page: Page) {
  await expect(page.getByLabel("Tempos em tempo real").first()).toContainText("1m 29s");
}

/** Tempos reais e elevadores chegam em pedidos separados. O resumo dos elevadores está escondido em mobile. */
async function waitForStationData(page: Page) {
  await expect(page.locator("article.direction.live").first()).toBeVisible();
  await expect(page.locator(".station-accessibility-overview")).toContainText("1 de 2 elevadores operacionais");
}

test.describe("início da rede (aspeto)", () => {
  test("início vazio", { tag: SCREENSHOT_TAG }, async ({ page }) => {
    await page.goto("/lisboa");
    await waitForStableRender(page);

    await expect(page).toHaveScreenshot("home-empty.png", { fullPage: true });
  });

  test("estação com tempos reais", { tag: SCREENSHOT_TAG }, async ({ page }) => {
    await page.goto(MARQUES_DE_POMBAL_PATH);
    await waitForStationData(page);
    await waitForStableRender(page);

    await expect(page).toHaveScreenshot("station-live.png", { fullPage: true });
  });

  test("grupos de favoritos", { tag: SCREENSHOT_TAG }, async ({ page }) => {
    await seedLocalStorage(page, FAVORITE_GROUPS);
    await page.goto("/lisboa");
    await waitForFavoriteTimes(page);
    await waitForStableRender(page);

    await expect(page.locator(".favorites-card")).toHaveScreenshot("favorite-groups.png");
  });

  test("pop-up de guardar estação", { tag: SCREENSHOT_TAG }, async ({ page }) => {
    await page.goto(MARQUES_DE_POMBAL_PATH);
    await waitForStationData(page);
    await page.locator(".results").getByRole("button", { name: "Guardar estação" }).click();
    await waitForStableRender(page);

    await expect(page).toHaveScreenshot("save-station-dialog.png");
  });

  test("aviso de perturbação", { tag: SCREENSHOT_TAG }, async ({ page }) => {
    await mockInterruptedLines(page, ["vermelha"]);
    await page.goto("/lisboa");
    await waitForStableRender(page);

    await expect(page.locator(".line-disruption-warning")).toHaveScreenshot("line-disruption-warning.png");
  });

  test("/lisboa cabe no ecrã sem scroll horizontal", async ({ page }) => {
    await seedLocalStorage(page, FAVORITE_GROUPS);
    await page.goto("/lisboa");
    await waitForFavoriteTimes(page);
    await waitForStableRender(page);

    await expectNoHorizontalScroll(page);
  });

  test(`${MARQUES_DE_POMBAL_PATH} cabe no ecrã sem scroll horizontal`, async ({ page }) => {
    await seedLocalStorage(page, FAVORITE_GROUPS);
    await page.goto(MARQUES_DE_POMBAL_PATH);
    await waitForStationData(page);
    await waitForStableRender(page);

    await expectNoHorizontalScroll(page);
  });

  test("alvos do início com o tamanho mínimo", async ({ page, isMobile }) => {
    await seedLocalStorage(page, FAVORITE_GROUPS);
    await page.goto("/lisboa");
    await waitForFavoriteTimes(page);
    await waitForStableRender(page);

    // Falha conhecida: em ecrãs táteis, os botões dos favoritos e "Usar estação mais próxima" têm menos de 44 px;
    // em desktop, "Editar" e "Eliminar" têm 21 px de altura e o botão "×" de remover tem 19 px de largura.
    // Quando a interface for corrigida (#106), este teste passa e o Playwright avisa para remover esta linha.
    // Só a partir daqui se espera a falha: se os dados não aparecerem, o teste tem de falhar.
    test.fail(true, "Alvos do início abaixo do tamanho mínimo (ver responsive-ui.md e WCAG 2.5.8).");
    await expectTargetsOfMinimumSize(page.locator("#homeView"), isMobile);
  });

  test("alvos da estação com o tamanho mínimo", async ({ page, isMobile }) => {
    await page.goto(MARQUES_DE_POMBAL_PATH);
    // Os botões "Seguir comboio" só aparecem com os tempos reais; medir antes disso dava um falso resultado.
    await expect(page.getByRole("link", { name: "Seguir comboio" }).first()).toBeVisible();
    await waitForStableRender(page);

    // Falha conhecida (#106): "Seguir comboio" tem cerca de 10 px de altura e, no iPad, as ações da estação têm 42 px.
    // Só a partir daqui se espera a falha: se os dados não aparecerem, o teste tem de falhar.
    test.fail(true, "Alvos da estação abaixo do tamanho mínimo (ver responsive-ui.md e WCAG 2.5.8).");
    await expectTargetsOfMinimumSize(page.locator("#homeView"), isMobile);
  });
});
