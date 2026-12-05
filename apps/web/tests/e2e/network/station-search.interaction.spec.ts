import { expect, test } from "../fixtures/test";

const MARQUES_DE_POMBAL_PATH = /\/lisboa\/estacoes\/marques-de-pombal$/;
const MARQUES_DE_POMBAL_COORDINATES = { latitude: 38.7246, longitude: -9.15 };

test.describe("pesquisa de estação", () => {
  test("abre a estação escolhida nas sugestões", async ({ page }) => {
    await page.goto("/lisboa");

    await page.getByLabel("Estação", { exact: true }).fill("marq");
    await page.getByRole("button", { name: /Marquês de Pombal/ }).click();

    await expect(page).toHaveURL(MARQUES_DE_POMBAL_PATH);
    await expect(page.getByRole("heading", { name: "Marquês de Pombal" })).toBeVisible();
  });

  test("abre a estação ao carregar em Enter com o nome completo", async ({ page }) => {
    await page.goto("/lisboa");

    await page.getByLabel("Estação", { exact: true }).fill("Marquês de Pombal");
    await page.getByLabel("Estação", { exact: true }).press("Enter");

    await expect(page).toHaveURL(MARQUES_DE_POMBAL_PATH);
  });

  test("abre a estação escolhida na lista", async ({ page }) => {
    await page.goto("/lisboa");

    await page.getByLabel("Escolher estação").selectOption({ label: "Marquês de Pombal" });

    await expect(page).toHaveURL(MARQUES_DE_POMBAL_PATH);
  });

  test("não mostra sugestões para uma pesquisa sem resultados", async ({ page }) => {
    await page.goto("/lisboa");

    await page.getByLabel("Estação", { exact: true }).fill("zzzz");

    await expect(page.locator("#station-suggestions")).toBeHidden();
  });

  test("volta ao início com Mudar estação", async ({ page }) => {
    await page.goto("/lisboa/estacoes/marques-de-pombal");

    await page.getByRole("link", { name: "Mudar estação" }).click();

    await expect(page).toHaveURL(/\/lisboa$/);
  });

  test.describe("com localização", () => {
    test.use({ geolocation: MARQUES_DE_POMBAL_COORDINATES, permissions: ["geolocation"] });

    test("abre a estação mais próxima", async ({ page }) => {
      await page.goto("/lisboa");

      await page.getByRole("button", { name: "Usar estação mais próxima" }).click();

      await expect(page).toHaveURL(MARQUES_DE_POMBAL_PATH);
    });
  });
});
