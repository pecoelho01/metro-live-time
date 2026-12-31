import type { Locator, Page } from "@playwright/test";
import { FAVORITE_GROUP_COLORS } from "@/app/(metro)/[network]/home/lib/favorite-group-appearance";
import {
  CLOSED_WAITING_RESPONSE,
  mockApiFailure,
  mockMetroApi,
  mockNearbyTrains,
  mockPartialWaitingTimes,
} from "../fixtures/api-mocks";
import { expect, SERVICE_HOURS_INSTANT, test } from "../fixtures/test";
import {
  blockFavoriteWrites,
  defaultFavoriteGroup,
  favoriteGroupsStorageKey,
  homeFavoriteGroup,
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
const MINIMUM_TEXT_CONTRAST = 4.5;

/** Contraste WCAG entre o branco e uma cor `rgb(r, g, b)`. */
function contrastWithWhite(color: string) {
  const [red, green, blue] = (color.match(/\d+/g) ?? []).map((channel) => {
    const share = Number(channel) / 255;
    return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  return 1.05 / (luminance + 0.05);
}

async function openGroupDialog(page: Page, groupName: string) {
  await page.getByRole("button", { name: `Editar grupo ${groupName}` }).click();
  const dialog = page.getByRole("dialog", { name: "Editar grupo" });
  await expect(dialog).toBeVisible();
  return dialog;
}

/** O botão e o título do pop-up mudam consoante a estação já seja favorita ou não. */
async function saveInHomeGroupTowardsOdivelas(page: Page, { openButton, dialogTitle }: { openButton: string; dialogTitle: string }) {
  await page.locator(".results").getByRole("button", { name: openButton }).click();
  const saveDialog = page.getByRole("dialog", { name: dialogTitle });
  await saveDialog.getByLabel("Sentido").selectOption({ label: "Amarela · Odivelas" });
  await saveDialog.getByLabel("Guardar num grupo").selectOption({ label: "Casa" });
  await saveDialog.getByRole("button", { name: "Guardar no grupo" }).click();
  await expect(saveDialog).toBeHidden();
}

/** Retém a resposta dos tempos até o teste a libertar. Tem de ser chamado antes de abrir a página. */
async function holdWaitingResponse(page: Page) {
  let releaseResponse = () => {};
  const released = new Promise<void>((resolve) => {
    releaseResponse = resolve;
  });
  await page.route("**/api/waiting/*", async (route) => {
    await released;
    await route.fallback();
  });
  return releaseResponse;
}

async function createGroup(page: Page, name: string) {
  const groupForm = page.locator(".favorite-group-form");
  await groupForm.getByLabel("Nome do novo grupo").fill(name);
  await groupForm.getByRole("button", { name: "Criar grupo" }).click();
}

/** "Em breve" tem sublinhado tracejado, "agora" tem sublinhado contínuo e um tempo normal não tem nenhum. */
async function expectWaitUnderlines(favoriteTimes: Locator, waits: { soon: string; now: string; normal: string }) {
  await expect(favoriteTimes.getByText(waits.soon)).toHaveCSS("text-decoration-line", "underline");
  await expect(favoriteTimes.getByText(waits.soon)).toHaveCSS("text-decoration-style", "dotted");
  await expect(favoriteTimes.getByText(waits.now)).toHaveCSS("text-decoration-line", "underline");
  await expect(favoriteTimes.getByText(waits.now)).toHaveCSS("text-decoration-style", "solid");
  await expect(favoriteTimes.getByText(waits.normal)).toHaveCSS("text-decoration-line", "none");
}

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
    await seedLocalStorage(page, lisbonFavoriteGroups([defaultFavoriteGroup(["MP"])]));

    await page.goto("/lisboa");

    const favoriteTimes = page.getByLabel("Tempos em tempo real");
    await expect(favoriteTimes).toContainText("Tempo real");
    await expect(favoriteTimes).toContainText("1m 29s");
  });

  test("com a circulação encerrada, o favorito diz que o metro está fechado", async ({ page }) => {
    await page.route("**/api/waiting/*", (route) => route.fulfill({ json: CLOSED_WAITING_RESPONSE }));
    await seedLocalStorage(page, lisbonFavoriteGroups([defaultFavoriteGroup(["MP"])]));

    await page.goto("/lisboa");

    await expect(page.locator(".favorite-times")).toHaveText("Metro encerrado");
    await expect(page.getByLabel("Tempos estimados")).toHaveCount(0);
    await expect(page.locator(".favorite-direction-time")).toHaveCount(0);
  });

  test("separa os tempos reais dos estimados no mesmo favorito", async ({ page }) => {
    await page.clock.setFixedTime(new Date("2026-01-15T12:00:00Z"));
    await mockPartialWaitingTimes(page);
    await seedLocalStorage(page, lisbonFavoriteGroups([defaultFavoriteGroup(["MP"])]));

    await page.goto("/lisboa");

    const liveTimes = page.getByLabel("Tempos em tempo real");
    await expect(liveTimes).toContainText("Tempo real");
    await expect(liveTimes.locator(".favorite-direction-time")).toHaveText([/Odivelas.*8m 00s/]);
    const estimatedTimes = page.getByLabel("Tempos estimados");
    await expect(estimatedTimes).toContainText("Estimado");
    await expect(estimatedTimes.locator(".favorite-direction-time")).toHaveCount(2);
    await expect(estimatedTimes).not.toContainText("Odivelas");
  });

  test("distingue os tempos próximos também sem depender da cor", async ({ page }) => {
    await mockNearbyTrains(page);
    await seedLocalStorage(page, lisbonFavoriteGroups([defaultFavoriteGroup(["MP"])]));

    await page.goto("/lisboa");

    await expectWaitUnderlines(page.getByLabel("Tempos em tempo real"), { soon: "4m 00s", now: "1m 30s", normal: "8m 00s" });
  });

  test("distingue também os tempos próximos estimados do Porto", async ({ page }) => {
    // A esta hora, a estimativa de Trindade tem um tempo de cada estado.
    await page.clock.setFixedTime(new Date("2026-01-15T12:04:00Z"));
    await seedLocalStorage(page, networkFavoriteGroups("porto", [defaultFavoriteGroup(["P5726"])]));

    await page.goto("/porto");

    await expectWaitUnderlines(page.getByLabel("Tempos estimados"), { soon: "3m 30s", now: "2m 45s", normal: "7m 45s" });
  });

  test("guarda o grupo escolhido e o sentido no localStorage", async ({ page }) => {
    await seedLocalStorage(page, lisbonFavoriteGroups([
      defaultFavoriteGroup([]),
      homeFavoriteGroup([]),
    ]));
    await page.goto(MARQUES_DE_POMBAL_PATH);

    await saveInHomeGroupTowardsOdivelas(page, { openButton: "Guardar estação", dialogTitle: "Guardar estação" });

    const [defaultGroup, homeGroup] = await readFavoriteGroups(page);
    expect(defaultGroup.stationCodes).toEqual([]);
    expect(homeGroup).toMatchObject({ name: "Casa", stationCodes: ["MP"], stationDirections: { MP: ODIVELAS_DIRECTION_KEY } });
  });

  test("guarda noutro grupo, com o sentido escolhido, uma estação que já é favorita", async ({ page }) => {
    await seedLocalStorage(page, lisbonFavoriteGroups([
      defaultFavoriteGroup(["MP"]),
      homeFavoriteGroup([]),
    ]));
    await page.goto(MARQUES_DE_POMBAL_PATH);

    await saveInHomeGroupTowardsOdivelas(page, { openButton: "Abrir opções do favorito", dialogTitle: "Opções do favorito" });

    const [defaultGroup, homeGroup] = await readFavoriteGroups(page);
    expect(defaultGroup.stationCodes).toEqual(["MP"]);
    expect(homeGroup).toMatchObject({ stationCodes: ["MP"], stationDirections: { MP: ODIVELAS_DIRECTION_KEY } });
  });

  test("não deixa criar um grupo com uma estação nova enquanto os sentidos carregam", async ({ page }) => {
    const releaseWaitingResponse = await holdWaitingResponse(page);
    await page.goto(MARQUES_DE_POMBAL_PATH);
    await page.locator(".results").getByRole("button", { name: "Guardar estação" }).click();
    const saveDialog = page.getByRole("dialog", { name: "Guardar estação" });
    await saveDialog.getByLabel("Nome do novo grupo").fill("Casa");
    const createButton = saveDialog.getByRole("button", { name: "Criar e guardar" });

    await expect(createButton).toBeDisabled();
    await expect(saveDialog.getByLabel("Sentido")).toContainText("A carregar sentidos…");
    expect((await readFavoriteGroups(page)).flatMap((group) => group.stationCodes)).toEqual([]);

    releaseWaitingResponse();
    await createButton.click();
    await expect(saveDialog).toBeHidden();

    const [, homeGroup] = await readFavoriteGroups(page);
    expect(homeGroup.stationDirections?.MP).toBeTruthy();
  });

  test("não apaga o sentido guardado enquanto os sentidos carregam", async ({ page }) => {
    const savedDirections = { MP: "Amarela toward-end" };
    await seedLocalStorage(page, lisbonFavoriteGroups([
      defaultFavoriteGroup([]),
      homeFavoriteGroup(["MP"], savedDirections),
    ]));
    const releaseWaitingResponse = await holdWaitingResponse(page);
    await page.goto(MARQUES_DE_POMBAL_PATH);
    await page.locator(".results").getByRole("button", { name: "Abrir opções do favorito" }).click();
    const saveDialog = page.getByRole("dialog", { name: "Opções do favorito" });
    await saveDialog.getByLabel("Guardar num grupo").selectOption({ label: "Casa" });
    const saveInGroupButton = saveDialog.getByRole("button", { name: "Guardar no grupo" });

    await expect(saveInGroupButton).toBeDisabled();
    await expect(saveDialog.getByLabel("Sentido")).toContainText("A carregar sentidos…");
    expect((await readFavoriteGroups(page))[1].stationDirections).toEqual(savedDirections);

    releaseWaitingResponse();
    await saveInGroupButton.click();
    await expect(saveDialog).toBeHidden();

    const [, homeGroup] = await readFavoriteGroups(page);
    expect(homeGroup.stationDirections).toEqual(savedDirections);
  });

  test("deixa guardar com um sentido estimado quando os tempos reais falham", async ({ page }) => {
    await mockApiFailure(page, "waiting");
    await seedLocalStorage(page, lisbonFavoriteGroups([
      defaultFavoriteGroup([]),
      homeFavoriteGroup([]),
    ]));
    await page.goto(MARQUES_DE_POMBAL_PATH);

    await page.locator(".results").getByRole("button", { name: "Guardar estação" }).click();
    const saveDialog = page.getByRole("dialog", { name: "Guardar estação" });
    await saveDialog.getByLabel("Guardar num grupo").selectOption({ label: "Casa" });
    await saveDialog.getByRole("button", { name: "Guardar no grupo" }).click();
    await expect(saveDialog).toBeHidden();

    const [, homeGroup] = await readFavoriteGroups(page);
    expect(homeGroup.stationCodes).toEqual(["MP"]);
    expect(homeGroup.stationDirections?.MP).toBeTruthy();
  });

  test("Remover dos favoritos tira a estação de todos os grupos", async ({ page }) => {
    await seedLocalStorage(page, lisbonFavoriteGroups([
      defaultFavoriteGroup(["MP"]),
      homeFavoriteGroup(["MP"], { MP: ODIVELAS_DIRECTION_KEY }),
    ]));
    await page.goto(MARQUES_DE_POMBAL_PATH);

    await page.locator(".results").getByRole("button", { name: "Abrir opções do favorito" }).click();
    await page.getByRole("button", { name: "Remover dos favoritos" }).click();
    await expect(page.locator(".results").getByRole("button", { name: "Guardar estação" })).toBeVisible();

    const storedGroups = await readFavoriteGroups(page);
    expect(storedGroups.map((group) => group.stationCodes)).toEqual([[], []]);
    expect(storedGroups[1].stationDirections).toEqual({});
  });

  test("guarda o novo nome do grupo e repõe o anterior quando o campo é apagado", async ({ page }) => {
    await seedLocalStorage(page, lisbonFavoriteGroups([
      defaultFavoriteGroup(["MP"]),
      homeFavoriteGroup(["MP"]),
    ]));
    await page.goto("/lisboa");

    const dialog = await openGroupDialog(page, "Casa");
    const nameInput = dialog.getByRole("textbox", { name: "Nome" });
    // Deixa o cursor no fim; a tecla End não o move em todos os sistemas.
    await nameInput.fill("Casa");
    // Letra a letra, como quem apaga o nome: cada passo intermédio é guardado.
    for (let letter = 0; letter < "Casa".length; letter += 1) await nameInput.press("Backspace");
    await expect(nameInput).toHaveValue("");
    await expect(dialog.getByText("O grupo precisa de um nome.")).toBeVisible();
    await expect(nameInput).toHaveAttribute("aria-invalid", "true");
    expect((await readFavoriteGroups(page))[1].name).toBe("Casa");

    await nameInput.fill("  Trabalho  ");
    await nameInput.press("Enter");
    await expect(dialog).toBeHidden();

    const [, storedHomeGroup] = await readFavoriteGroups(page);
    expect(storedHomeGroup).toMatchObject({ id: "casa", name: "Trabalho", stationCodes: ["MP"] });
  });

  test("elimina o grupo do localStorage e mantém o grupo por defeito", async ({ page }) => {
    await seedLocalStorage(page, lisbonFavoriteGroups([
      defaultFavoriteGroup(["MP"]),
      homeFavoriteGroup(["MP"]),
    ]));
    await page.goto("/lisboa");

    const dialog = await openGroupDialog(page, "Casa");
    await dialog.getByRole("button", { name: "Eliminar grupo" }).click();
    await expect(page.locator(".favorites-card").getByText("Casa", { exact: true })).toBeHidden();

    const storedGroups = await readFavoriteGroups(page);
    expect(storedGroups.map((group) => group.id)).toEqual(["my-favorites"]);
  });

  for (const { networkId, path, stationCode } of [
    { networkId: "lisbon", path: "/lisboa", stationCode: "MP" },
    { networkId: "porto", path: "/porto", stationCode: "P5726" },
  ] as const) {
    test(`o ícone, a cor e a ordem mantêm-se depois de recarregar (${path})`, async ({ page }) => {
      await seedLocalStorage(page, networkFavoriteGroups(networkId, [
        defaultFavoriteGroup([stationCode]),
        homeFavoriteGroup([stationCode]),
      ]));
      await page.goto(path);

      const dialog = await openGroupDialog(page, "Casa");
      await dialog.getByRole("radio", { name: "Casa" }).check();
      await dialog.getByRole("radio", { name: "Petróleo" }).check();
      await dialog.getByRole("button", { name: "Subir" }).click();
      await page.reload();

      await expect(page.locator(".favorite-group__heading strong")).toHaveText(["Casa", "Os meus favoritos"]);
      await expect(page.locator(".favorite-group-icon").first()).toHaveAttribute("data-color", "petrol");
      const [homeGroup] = await readFavoriteGroups(page, networkId);
      expect(homeGroup).toMatchObject({ id: "casa", icon: "home", color: "petrol", stationCodes: [stationCode] });
    });
  }

  test("abre dados antigos ou inválidos com o aspeto por omissão, sem perder nada", async ({ page }) => {
    const invalidGroup = { ...homeFavoriteGroup(["MP"]), icon: "foguetão", color: "#ff0000" };
    await seedLocalStorage(page, {
      [FAVORITE_GROUPS_KEY]: JSON.stringify({ version: 1, groups: [defaultFavoriteGroup(["MP"]), invalidGroup] }),
    });

    await page.goto("/lisboa");

    await expect(page.locator(".favorite-group__heading strong")).toHaveText(["Os meus favoritos", "Casa"]);
    await expect(page.locator(".favorite-station-row")).toHaveCount(2);
    await expect(page.locator(".favorite-group-icon[data-color]")).toHaveCount(0);
    const dialog = await openGroupDialog(page, "Casa");
    await expect(dialog.getByRole("radio", { name: "Estrela" })).toBeChecked();
    await expect(dialog.getByRole("radio", { name: "Sem cor" })).toBeChecked();
  });

  test("cada cor pinta o ícone com um fundo opaco, diferente das outras e legível", async ({ page }) => {
    const coloredGroups = FAVORITE_GROUP_COLORS.map(({ id, label }) => ({ id, name: label, stationCodes: [], color: id }));
    await seedLocalStorage(page, lisbonFavoriteGroups([defaultFavoriteGroup(["MP"]), ...coloredGroups]));
    await page.goto("/lisboa");
    const badges = page.locator(".favorite-group-icon[data-color]");
    await expect(badges).toHaveCount(FAVORITE_GROUP_COLORS.length);

    const backgrounds = await badges.evaluateAll((elements) => (
      elements.map((element) => getComputedStyle(element).backgroundColor)
    ));

    expect(new Set(backgrounds).size).toBe(FAVORITE_GROUP_COLORS.length);
    for (const badge of await badges.all()) await expect(badge).toHaveCSS("color", "rgb(255, 255, 255)");
    for (const background of backgrounds) {
      // `rgb` sem quarto valor: o fundo é opaco.
      expect(background).toMatch(/^rgb\(\d+, \d+, \d+\)$/);
      expect(contrastWithWhite(background), background).toBeGreaterThanOrEqual(MINIMUM_TEXT_CONTRAST);
    }
  });

  test("a opção Sem cor tem contorno e, por escolher, um traço", async ({ page }) => {
    await seedLocalStorage(page, lisbonFavoriteGroups([
      defaultFavoriteGroup(["MP"]),
      { ...homeFavoriteGroup(["MP"]), color: "pink" },
    ]));
    await page.goto("/lisboa");

    const dialog = await openGroupDialog(page, "Casa");
    const noColor = dialog.locator(".favorite-group-dialog__swatch:not([data-color])");

    // No tema claro, o `--ink` sobre vidro é preto.
    await expect(noColor).toHaveCSS("border-top-color", "rgb(0, 0, 0)");
    await expect(noColor).not.toHaveCSS("background-image", "none");
    await dialog.getByRole("radio", { name: "Sem cor" }).check();
    await expect(noColor).toHaveCSS("background-image", "none");
    await expect(noColor).toHaveCSS("border-top-color", "rgb(0, 0, 0)");
  });

  test.describe("edição de um grupo e tempos", () => {
    test.beforeEach(async ({ page }) => {
      // Um relógio que se pode parar, para a atualização dos 10 s não se confundir com um pedido provocado pela edição.
      await page.clock.install({ time: SERVICE_HOURS_INSTANT });
    });

    test("editar e reordenar um grupo não pede nem limpa os tempos", async ({ page }) => {
      const waitingRequests: string[] = [];
      page.on("request", (request) => {
        if (request.url().includes("/api/waiting/")) waitingRequests.push(request.url());
      });
      await seedLocalStorage(page, lisbonFavoriteGroups([defaultFavoriteGroup(["MP"]), homeFavoriteGroup(["MP"])]));
      await page.goto("/lisboa");
      const favoriteTimes = page.getByLabel("Tempos em tempo real");
      await expect(favoriteTimes).toHaveCount(2);
      const pageTime = await page.evaluate(() => Date.now());
      await page.clock.pauseAt(pageTime + 1_000);
      const requestCount = waitingRequests.length;
      // Se os tempos fossem limpos e pedidos de novo, sem resposta voltariam à espera.
      await holdWaitingResponse(page);

      const dialog = await openGroupDialog(page, "Casa");
      await dialog.getByRole("textbox", { name: "Nome" }).fill("Trabalho");
      await dialog.getByRole("radio", { name: "Escola" }).check();
      await dialog.getByRole("radio", { name: "Rosa" }).check();
      await dialog.getByRole("button", { name: "Subir" }).click();
      await dialog.getByRole("button", { name: "Fechar" }).click();

      await expect(page.locator(".favorite-group__heading strong")).toHaveText(["Trabalho", "Os meus favoritos"]);
      await expect(favoriteTimes).toHaveText([/1m 29s/, /1m 29s/]);
      expect(waitingRequests).toHaveLength(requestCount);
    });
  });

  for (const { networkId, path, stationCode } of [
    { networkId: "lisbon", path: "/lisboa", stationCode: "MP" },
    { networkId: "porto", path: "/porto", stationCode: "P5726" },
  ] as const) {
    test(`mantém os favoritos guardados em dois separadores (${path})`, async ({ page, context, unexpectedProblems }) => {
      await seedLocalStorage(page, networkFavoriteGroups(networkId, [defaultFavoriteGroup([stationCode])]));
      await page.goto(path);
      const otherTab = await context.newPage();
      await mockMetroApi(otherTab, (request) => {
        unexpectedProblems.push(`Pedido sem mock: ${request.method()} ${new URL(request.url()).pathname}`);
      });
      await otherTab.goto(path);

      // Com repetição, porque a nova página ainda pode estar a hidratar; só cria o grupo uma vez.
      await expect(async () => {
        const homeGroup = otherTab.locator(".favorite-group").getByText("Casa", { exact: true });
        if (!await homeGroup.isVisible()) await createGroup(otherTab, "Casa");
        await expect(homeGroup).toBeVisible({ timeout: 1000 });
      }).toPass();
      await expect(page.locator(".favorite-group").getByText("Casa", { exact: true })).toBeVisible();

      await createGroup(page, "Trabalho");
      await expect(otherTab.locator(".favorite-group").getByText("Trabalho", { exact: true })).toBeVisible();

      await page.reload();
      await expect(page.locator(".favorite-group__heading strong")).toHaveText(["Os meus favoritos", "Casa", "Trabalho"]);
    });
  }

  test("avisa quando o browser não deixa guardar os favoritos", async ({ page }) => {
    // Os favoritos são escritos antes de bloquear a escrita, por isso a leitura continua a funcionar.
    await seedLocalStorage(page, lisbonFavoriteGroups([defaultFavoriteGroup(["MP"])]));
    await blockFavoriteWrites(page);

    await page.goto("/lisboa");

    const favoritesCard = page.locator(".favorites-card");
    await expect(favoritesCard.getByRole("status").filter({ hasText: STORAGE_WARNING })).toBeVisible();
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

  for (const { network, stationPath } of [
    { network: "Lisboa", stationPath: MARQUES_DE_POMBAL_PATH },
    { network: "Porto", stationPath: "/porto/estacoes/trindade" },
  ]) {
    test(`avisa na página da estação quando não consegue guardar o favorito (${network})`, async ({ page }) => {
      await blockFavoriteWrites(page);
      await page.goto(stationPath);

      const results = page.locator(".results");
      await results.getByRole("button", { name: "Guardar estação" }).click();
      const saveDialog = page.getByRole("dialog", { name: "Guardar estação" });
      await saveDialog.getByLabel("Nome do novo grupo").fill("Casa");
      await saveDialog.getByRole("button", { name: "Criar e guardar" }).click();

      await expect(results.getByRole("button", { name: "Abrir opções do favorito" })).toBeVisible();
      await expect(results.getByRole("status").filter({ hasText: STORAGE_WARNING })).toBeVisible();
    });
  }

  test("mostra os favoritos do Porto com tempos estimados, sem pedir tempos reais", async ({ page }) => {
    const waitingRequests: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("/api/waiting/")) waitingRequests.push(request.url());
    });
    await seedLocalStorage(page, networkFavoriteGroups("porto", [defaultFavoriteGroup(["P5726"])]));

    await page.goto("/porto");
    // Provar que um pedido não acontece exige esperar pela rede parada.
    await page.waitForLoadState("networkidle");

    const favoritesCard = page.locator(".favorites-card");
    await expect(favoritesCard.getByRole("button", { name: "Trindade", exact: true })).toBeVisible();
    await expect(favoritesCard.getByLabel("Tempos estimados")).toContainText("Estimado");
    expect(waitingRequests).toEqual([]);
  });
});
