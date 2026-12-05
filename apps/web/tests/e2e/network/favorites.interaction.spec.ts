import { expect, test } from "../fixtures/test";
import { lisbonFavoriteGroups, seedLocalStorage } from "../fixtures/storage";

const MARQUES_DE_POMBAL_PATH = "/lisboa/estacoes/marques-de-pombal";
const MARQUES_DE_POMBAL_FAVORITE = lisbonFavoriteGroups([
  { id: "my-favorites", name: "Os meus favoritos", stationCodes: ["MP"] },
]);

test.describe("favoritos", () => {
  test("guarda a estação num grupo novo a partir do pop-up", async ({ page }) => {
    await page.goto(MARQUES_DE_POMBAL_PATH);

    await page.locator(".results").getByRole("button", { name: "Guardar estação" }).click();
    const saveDialog = page.getByRole("dialog", { name: "Guardar estação" });
    await saveDialog.getByLabel("Nome do novo grupo").fill("Casa");
    await saveDialog.getByRole("button", { name: "Criar e guardar" }).click();

    await expect(saveDialog).toBeHidden();
    await expect(page.locator(".results").getByRole("button", { name: "Abrir opções do favorito" })).toBeVisible();
    await page.getByRole("link", { name: "Mudar estação" }).click();
    await expect(page.locator(".favorites-card").getByText("Casa", { exact: true })).toBeVisible();
  });

  test("fecha o pop-up sem guardar", async ({ page }) => {
    await page.goto(MARQUES_DE_POMBAL_PATH);

    await page.locator(".results").getByRole("button", { name: "Guardar estação" }).click();
    await page.getByRole("button", { name: "Fechar pop-up" }).click();

    await expect(page.getByRole("dialog")).toBeHidden();
  });

  test("remove uma estação de um grupo", async ({ page }) => {
    await seedLocalStorage(page, MARQUES_DE_POMBAL_FAVORITE);
    await page.goto("/lisboa");

    await page.getByRole("button", { name: "Remover Marquês de Pombal do grupo" }).click();

    await expect(page.getByRole("button", { name: "Marquês de Pombal", exact: true })).toBeHidden();
  });

  test("abre uma estação favorita", async ({ page }) => {
    await seedLocalStorage(page, MARQUES_DE_POMBAL_FAVORITE);
    await page.goto("/lisboa");

    await page.locator(".favorites-card").getByRole("button", { name: "Marquês de Pombal", exact: true }).click();

    await expect(page).toHaveURL(/\/lisboa\/estacoes\/marques-de-pombal$/);
  });

  test("cria um grupo vazio", async ({ page }) => {
    await seedLocalStorage(page, MARQUES_DE_POMBAL_FAVORITE);
    await page.goto("/lisboa");

    const groupForm = page.locator(".favorite-group-form");
    await groupForm.getByLabel("Nome do novo grupo").fill("Trabalho");
    await groupForm.getByRole("button", { name: "Criar grupo" }).click();

    await expect(page.locator(".favorite-group").getByText("Trabalho", { exact: true })).toBeVisible();
  });
});
