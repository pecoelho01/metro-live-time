import { expect, test } from "../fixtures/test";
import { lisbonFavoriteGroups, seedLocalStorage } from "../fixtures/storage";

const FAVORITE_GROUPS_KEY = "metro-favorite-groups-lisbon";
const LEGACY_FAVORITES_KEY = "metro-favorite-stations-lisbon";

test.describe("favoritos (dados)", () => {
  test("guarda o grupo no localStorage e mantém-no depois de recarregar", async ({ page }) => {
    await page.goto("/lisboa/estacoes/marques-de-pombal");
    await page.locator(".results").getByRole("button", { name: "Guardar estação" }).click();
    const saveDialog = page.getByRole("dialog", { name: "Guardar estação" });
    await saveDialog.getByLabel("Nome do novo grupo").fill("Casa");
    await saveDialog.getByRole("button", { name: "Criar e guardar" }).click();

    const storedText = await page.evaluate((key) => localStorage.getItem(key), FAVORITE_GROUPS_KEY);
    expect(storedText).toContain("\"name\":\"Casa\"");
    expect(storedText).toContain("\"MP\"");

    await page.reload();
    await page.goto("/lisboa");
    await expect(page.locator(".favorites-card").getByText("Casa", { exact: true })).toBeVisible();
    await expect(page.locator(".favorites-card").getByRole("button", { name: "Marquês de Pombal", exact: true })).toBeVisible();
  });

  test("migra os favoritos do formato antigo para o grupo por defeito", async ({ page }) => {
    await seedLocalStorage(page, { [LEGACY_FAVORITES_KEY]: JSON.stringify(["MP", "CODIGO-INEXISTENTE"]) });

    await page.goto("/lisboa");

    const favoritesCard = page.locator(".favorites-card");
    await expect(favoritesCard.getByText("Os meus favoritos")).toBeVisible();
    await expect(favoritesCard.getByRole("button", { name: "Marquês de Pombal", exact: true })).toBeVisible();
    await expect(favoritesCard.locator(".favorite-station-row")).toHaveCount(1);
  });

  test("ignora favoritos corrompidos sem partir a página", async ({ page }) => {
    await seedLocalStorage(page, { [FAVORITE_GROUPS_KEY]: "{ isto não é JSON" });

    await page.goto("/lisboa");

    await expect(page.getByRole("heading", { name: "Próximos metros" })).toBeVisible();
    await expect(page.locator(".favorites-card")).toBeHidden();
  });

  test("mostra os tempos reais da estação favorita", async ({ page }) => {
    await seedLocalStorage(page, lisbonFavoriteGroups([
      { id: "my-favorites", name: "Os meus favoritos", stationCodes: ["MP"] },
    ]));

    await page.goto("/lisboa");

    const favoriteTimes = page.getByLabel("Tempos em tempo real");
    await expect(favoriteTimes).toContainText("Tempo real");
    await expect(favoriteTimes).toContainText("1m 29s");
  });
});
