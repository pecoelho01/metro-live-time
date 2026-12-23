import { expect, test } from "../fixtures/test";
import {
  blockFavoriteWrites,
  favoriteGroupsStorageKey,
  lisbonFavoriteGroups,
  networkFavoriteGroups,
  readFavoriteGroups,
  seedLocalStorage,
} from "../fixtures/storage";

const FAVORITE_GROUPS_KEY = favoriteGroupsStorageKey("lisbon");
const MARQUES_DE_POMBAL_PATH = "/lisboa/estacoes/marques-de-pombal";
// Chave de sentido que a aplicação guarda para "Amarela · Odivelas" em Marquês de Pombal.
const ODIVELAS_DIRECTION_KEY = "Amarela toward-start";
const STORAGE_WARNING = "Não foi possível guardar os favoritos neste browser.";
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

  test("guarda o grupo escolhido e o sentido no localStorage", async ({ page }) => {
    await seedLocalStorage(page, lisbonFavoriteGroups([
      { id: "my-favorites", name: "Os meus favoritos", stationCodes: [] },
      { id: "casa", name: "Casa", stationCodes: [] },
    ]));
    await page.goto(MARQUES_DE_POMBAL_PATH);

    await page.locator(".results").getByRole("button", { name: "Guardar estação" }).click();
    const saveDialog = page.getByRole("dialog", { name: "Guardar estação" });
    await saveDialog.getByLabel("Sentido").selectOption({ label: "Amarela · Odivelas" });
    await saveDialog.getByLabel("Guardar num grupo").selectOption({ label: "Casa" });
    await saveDialog.getByRole("button", { name: "Guardar no grupo" }).click();
    await expect(saveDialog).toBeHidden();

    const [defaultGroup, homeGroup] = await readFavoriteGroups(page);
    expect(defaultGroup.stationCodes).toEqual([]);
    expect(homeGroup).toMatchObject({ name: "Casa", stationCodes: ["MP"], stationDirections: { MP: ODIVELAS_DIRECTION_KEY } });
  });

  test("acrescenta a estação atual a um grupo com o sentido escolhido", async ({ page }) => {
    // Bug: o "+ Adicionar estação atual" de cada grupo nunca fica visível. Só existe com uma estação escolhida,
    // mas na página da estação o painel de favoritos está escondido (`#homeView.station-selected .picker` em
    // stations.css) e no início não há estação escolhida. Mesmo visível, só mostraria os sentidos das estações
    // que já são favoritas ("Sentido indisponível" numa estação nova). Issue por criar.
    test.fail();
    await seedLocalStorage(page, lisbonFavoriteGroups([
      { id: "my-favorites", name: "Os meus favoritos", stationCodes: ["MP"] },
      { id: "casa", name: "Casa", stationCodes: [] },
    ]));
    await page.goto(MARQUES_DE_POMBAL_PATH);

    const homeGroup = page.locator(".favorite-group").filter({ hasText: "Casa" });
    await expect(homeGroup.getByRole("button", { name: "+ Adicionar estação atual" })).toBeVisible();
    await homeGroup.getByLabel("Sentido").selectOption({ label: "Amarela · Odivelas" });
    await homeGroup.getByRole("button", { name: "+ Adicionar estação atual" }).click();

    await expect(homeGroup.getByRole("button", { name: "Marquês de Pombal", exact: true })).toBeVisible();
    const [, storedHomeGroup] = await readFavoriteGroups(page);
    expect(storedHomeGroup).toMatchObject({ stationCodes: ["MP"], stationDirections: { MP: ODIVELAS_DIRECTION_KEY } });
  });

  test("Remover dos favoritos tira a estação de todos os grupos", async ({ page }) => {
    await seedLocalStorage(page, lisbonFavoriteGroups([
      { id: "my-favorites", name: "Os meus favoritos", stationCodes: ["MP"] },
      { id: "casa", name: "Casa", stationCodes: ["MP"], stationDirections: { MP: ODIVELAS_DIRECTION_KEY } },
    ]));
    await page.goto(MARQUES_DE_POMBAL_PATH);

    await page.locator(".results").getByRole("button", { name: "Abrir opções do favorito" }).click();
    await page.getByRole("button", { name: "Remover dos favoritos" }).click();
    await expect(page.locator(".results").getByRole("button", { name: "Guardar estação" })).toBeVisible();

    const storedGroups = await readFavoriteGroups(page);
    expect(storedGroups.map((group) => group.stationCodes)).toEqual([[], []]);
    expect(storedGroups[1].stationDirections).toEqual({});
  });

  test("guarda o novo nome do grupo e ignora o pedido cancelado", async ({ page }) => {
    await seedLocalStorage(page, lisbonFavoriteGroups([
      { id: "my-favorites", name: "Os meus favoritos", stationCodes: ["MP"] },
      { id: "casa", name: "Casa", stationCodes: ["MP"] },
    ]));
    await page.goto("/lisboa");

    page.once("dialog", (dialog) => dialog.dismiss());
    await page.getByRole("button", { name: "Editar" }).click();
    await expect(page.locator(".favorites-card").getByText("Casa", { exact: true })).toBeVisible();

    page.once("dialog", async (dialog) => {
      expect(dialog.type()).toBe("prompt");
      expect(dialog.message()).toBe("Nome do grupo");
      expect(dialog.defaultValue()).toBe("Casa");
      await dialog.accept("  Trabalho  ");
    });
    await page.getByRole("button", { name: "Editar" }).click();
    await expect(page.locator(".favorites-card").getByText("Trabalho", { exact: true })).toBeVisible();

    const [, storedHomeGroup] = await readFavoriteGroups(page);
    expect(storedHomeGroup).toMatchObject({ id: "casa", name: "Trabalho", stationCodes: ["MP"] });
  });

  test("elimina o grupo do localStorage e mantém o grupo por defeito", async ({ page }) => {
    await seedLocalStorage(page, lisbonFavoriteGroups([
      { id: "my-favorites", name: "Os meus favoritos", stationCodes: ["MP"] },
      { id: "casa", name: "Casa", stationCodes: ["MP"] },
    ]));
    await page.goto("/lisboa");

    await page.getByRole("button", { name: "Eliminar" }).click();
    await expect(page.locator(".favorites-card").getByText("Casa", { exact: true })).toBeHidden();

    const storedGroups = await readFavoriteGroups(page);
    expect(storedGroups.map((group) => group.id)).toEqual(["my-favorites"]);
    // O grupo por defeito não tem as ações de editar e eliminar.
    await expect(page.getByRole("button", { name: "Eliminar" })).toBeHidden();
  });

  test("avisa quando o browser não deixa guardar os favoritos", async ({ page }) => {
    // Os favoritos são escritos antes de bloquear a escrita, por isso a leitura continua a funcionar.
    await seedLocalStorage(page, lisbonFavoriteGroups([
      { id: "my-favorites", name: "Os meus favoritos", stationCodes: ["MP"] },
    ]));
    await blockFavoriteWrites(page);

    await page.goto("/lisboa");

    const favoritesCard = page.locator(".favorites-card");
    await expect(favoritesCard.getByRole("status")).toHaveText(STORAGE_WARNING);
    await expect(favoritesCard.getByRole("button", { name: "Marquês de Pombal", exact: true })).toBeVisible();
  });

  test("mantém o favorito durante a visita quando a escrita falha", async ({ page }) => {
    await blockFavoriteWrites(page);
    await page.goto(MARQUES_DE_POMBAL_PATH);

    await page.locator(".results").getByRole("button", { name: "Guardar estação" }).click();
    const saveDialog = page.getByRole("dialog", { name: "Guardar estação" });
    await saveDialog.getByLabel("Nome do novo grupo").fill("Casa");
    await saveDialog.getByRole("button", { name: "Criar e guardar" }).click();

    await expect(page.locator(".results").getByRole("button", { name: "Abrir opções do favorito" })).toBeVisible();
    expect(await page.evaluate((key) => localStorage.getItem(key), FAVORITE_GROUPS_KEY)).toBeNull();
  });

  test("avisa na página da estação quando não consegue guardar o favorito", async ({ page }) => {
    // Bug: o aviso só existe no painel de favoritos, que está escondido na página da estação
    // (`#homeView.station-selected .picker` em stations.css). Quem guarda uma estação nessa página não sabe que
    // o favorito se perde ao sair. Issue por criar.
    test.fail();
    await blockFavoriteWrites(page);
    await page.goto(MARQUES_DE_POMBAL_PATH);

    await page.locator(".results").getByRole("button", { name: "Guardar estação" }).click();
    const saveDialog = page.getByRole("dialog", { name: "Guardar estação" });
    await saveDialog.getByLabel("Nome do novo grupo").fill("Casa");
    await saveDialog.getByRole("button", { name: "Criar e guardar" }).click();

    await expect(page.getByText(STORAGE_WARNING)).toBeVisible();
  });

  test("mostra os favoritos do Porto com tempos estimados, sem pedir tempos reais", async ({ page }) => {
    const waitingRequests: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("/api/waiting/")) waitingRequests.push(request.url());
    });
    await seedLocalStorage(page, networkFavoriteGroups("porto", [
      { id: "my-favorites", name: "Os meus favoritos", stationCodes: ["P5726"] },
    ]));

    await page.goto("/porto");
    // Provar que um pedido não acontece exige esperar pela rede parada.
    await page.waitForLoadState("networkidle");

    const favoritesCard = page.locator(".favorites-card");
    await expect(favoritesCard.getByRole("button", { name: "Trindade", exact: true })).toBeVisible();
    await expect(favoritesCard.getByLabel("Tempos estimados")).toContainText("Estimado");
    expect(waitingRequests).toEqual([]);
  });
});
