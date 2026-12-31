import type { Page } from "@playwright/test";
import {
  defaultFavoriteGroup,
  homeFavoriteGroup,
  lisbonFavoriteGroups,
  readFavoriteGroups,
  seedLocalStorage,
} from "../fixtures/storage";
import { expect, test } from "../fixtures/test";
import { openTrainDetailsWithKeyboard, stationDetails, trainDetails, openMap3D } from "../helpers/map";

// Só em `logic` (Chromium): no Safari, o Tab só percorre as ligações com uma opção do sistema ativa.
const MARQUES_DE_POMBAL_PATH = "/lisboa/estacoes/marques-de-pombal";
const TRINDADE_PATH = "/porto/estacoes/trindade";
const MAXIMUM_TAB_STOPS = 40;
const PAGES_WITH_VISIBLE_FOCUS = [
  "/",
  "/lisboa",
  MARQUES_DE_POMBAL_PATH,
  "/lisboa/linhas",
  "/lisboa/viagem",
  "/lisboa/definicoes",
  "/porto",
];

interface TabStop {
  name: string;
  isCurrentPage: boolean;
  hasVisibleFocus: boolean;
}

/** Descreve o elemento com foco e compara o aspeto dele com e sem foco. */
async function readTabStop(page: Page): Promise<TabStop | null> {
  return page.evaluate(() => {
    const element = document.activeElement;
    if (!(element instanceof HTMLElement) || element === document.body) return null;

    function appearance(target: HTMLElement) {
      const { outlineStyle, outlineWidth, outlineColor, boxShadow, borderColor, backgroundColor } = getComputedStyle(target);
      const outline = outlineStyle === "none" ? "" : `${outlineStyle} ${outlineWidth} ${outlineColor}`;
      return [outline, boxShadow, borderColor, backgroundColor].join("|");
    }

    // Sem transições, para o aspeto mudar logo e não a meio da animação.
    element.style.transition = "none";
    const focusedAppearance = appearance(element);
    element.blur();
    const blurredAppearance = appearance(element);
    element.focus();

    const labelledName = element.getAttribute("aria-label")
      ?? (element instanceof HTMLInputElement || element instanceof HTMLSelectElement ? element.labels?.[0]?.textContent : null);
    return {
      name: (labelledName ?? element.textContent ?? "").trim(),
      isCurrentPage: element.getAttribute("aria-current") === "page",
      hasVisibleFocus: focusedAppearance !== blurredAppearance,
    };
  });
}

/** Carrega em Tab até o foco sair da página. Se nunca sair, o foco está preso e o teste falha. */
async function tabThroughPage(page: Page): Promise<TabStop[]> {
  const tabStops: TabStop[] = [];
  while (tabStops.length < MAXIMUM_TAB_STOPS) {
    await page.keyboard.press("Tab");
    const tabStop = await readTabStop(page);
    if (!tabStop) return tabStops;
    tabStops.push(tabStop);
  }
  throw new Error(`O foco não saiu da página ao fim de ${MAXIMUM_TAB_STOPS} elementos.`);
}

function saveButton(page: Page) {
  return page.locator(".results").getByRole("button", { name: "Guardar estação" });
}

function saveDialog(page: Page) {
  return page.getByRole("dialog", { name: "Guardar estação" });
}

async function openSaveDialogWithKeyboard(page: Page, stationPath = MARQUES_DE_POMBAL_PATH) {
  await page.goto(stationPath);
  await saveButton(page).focus();
  await page.keyboard.press("Enter");
  await expect(saveDialog(page)).toBeVisible();
}

test.describe("teclado", () => {
  test("o Tab percorre o início pela ordem do ecrã", async ({ page }) => {
    await page.goto("/lisboa");

    const names = (await tabThroughPage(page)).map(({ name }) => name);

    expect(names).toEqual([
      "MetroLiveTime — Lisboa",
      "Início",
      "Viagem",
      "Linhas",
      "Mapa",
      "Sobre",
      "Rede atual: Lisboa · Mudar de metro",
      "Definições",
      "Estação",
      "Escolher estação",
      "Usar estação mais próxima",
    ]);
  });

  for (const path of PAGES_WITH_VISIBLE_FOCUS) {
    test(`o foco é sempre visível e não fica preso (${path})`, async ({ page }) => {
      await page.goto(path);

      const tabStops = await tabThroughPage(page);

      expect(tabStops.length).toBeGreaterThan(0);
      expect(tabStops.filter(({ hasVisibleFocus }) => !hasVisibleFocus)).toEqual([]);
    });
  }

  for (const colorScheme of ["light", "dark"] as const) {
    test(`o foco é visível no item do menu da página atual (${colorScheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme });
      await page.goto("/lisboa");
      await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);

      const currentPageStop = (await tabThroughPage(page)).find(({ isCurrentPage }) => isCurrentPage);

      expect(currentPageStop?.name).toBe("Início");
      expect(currentPageStop?.hasVisibleFocus).toBe(true);
    });
  }

  test("guarda uma estação num grupo novo só com o teclado", async ({ page }) => {
    await openSaveDialogWithKeyboard(page);

    // O pop-up vem logo a seguir ao botão: fechar, sentido, grupo e nome do novo grupo.
    for (const control of [
      saveDialog(page).getByRole("button", { name: "Fechar pop-up" }),
      saveDialog(page).getByLabel("Sentido"),
      saveDialog(page).getByLabel("Guardar num grupo"),
      saveDialog(page).getByLabel("Nome do novo grupo"),
    ]) {
      await page.keyboard.press("Tab");
      await expect(control).toBeFocused();
    }
    await page.keyboard.type("Casa");
    // Enquanto os sentidos carregam, o Enter não submete.
    await expect(saveDialog(page).getByRole("button", { name: "Criar e guardar" })).toBeEnabled();
    await page.keyboard.press("Enter");

    await expect(saveDialog(page)).toBeHidden();
    expect((await readFavoriteGroups(page)).map(({ name }) => name)).toContain("Casa");
    await expect(page.locator(".results").getByRole("button", { name: "Abrir opções do favorito" })).toBeFocused();
  });

  for (const stationPath of [MARQUES_DE_POMBAL_PATH, TRINDADE_PATH]) {
    test(`o Escape fecha o pop-up de guardar (${stationPath})`, async ({ page }) => {
      await openSaveDialogWithKeyboard(page, stationPath);

      await page.keyboard.press("Escape");

      await expect(saveDialog(page)).toBeHidden();
      // O botão só mantém este nome enquanto a estação não estiver guardada.
      await expect(saveButton(page)).toBeVisible();
    });
  }

  for (const stationPath of [MARQUES_DE_POMBAL_PATH, TRINDADE_PATH]) {
    test(`fechar o pop-up de guardar devolve o foco ao botão que o abriu (${stationPath})`, async ({ page }) => {
      await openSaveDialogWithKeyboard(page, stationPath);

      await saveDialog(page).getByRole("button", { name: "Fechar pop-up" }).press("Enter");

      await expect(saveDialog(page)).toBeHidden();
      await expect(saveButton(page)).toBeFocused();
    });
  }

  test("edita o ícone de um grupo só com o teclado e o Escape devolve o foco ao lápis", async ({ page }) => {
    await seedLocalStorage(page, lisbonFavoriteGroups([defaultFavoriteGroup(["MP"]), homeFavoriteGroup(["MP"])]));
    await page.goto("/lisboa");
    const pencil = page.getByRole("button", { name: "Editar grupo Casa" });
    await pencil.focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: "Editar grupo" });

    // O diálogo foca o primeiro controlo: fechar, nome e o ícone escolhido.
    await expect(dialog.getByRole("button", { name: "Fechar" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(dialog.getByRole("textbox", { name: "Nome" })).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(dialog.getByRole("radio", { name: "Estrela" })).toBeFocused();
    // O botão de opção é transparente: o contorno que se vê é o da etiqueta.
    const starOption = dialog.locator(".favorite-group-dialog__option[title='Estrela']");
    const homeOption = dialog.locator(".favorite-group-dialog__option[title='Casa']");
    await expect(starOption).toHaveCSS("outline-style", "solid");
    await expect(homeOption).toHaveCSS("outline-style", "none");
    await page.keyboard.press("ArrowRight");
    await expect(dialog.getByRole("radio", { name: "Casa" })).toBeChecked();
    await expect(homeOption).toHaveCSS("outline-style", "solid");
    await expect(starOption).toHaveCSS("outline-style", "none");
    await page.keyboard.press("Escape");

    await expect(dialog).toBeHidden();
    await expect(pencil).toBeFocused();
    expect((await readFavoriteGroups(page))[1].icon).toBe("home");
  });

  test("reordenar um grupo com o teclado não perde o foco, mesmo no extremo", async ({ page }) => {
    await seedLocalStorage(page, lisbonFavoriteGroups([defaultFavoriteGroup(["MP"]), homeFavoriteGroup(["MP"])]));
    await page.goto("/lisboa");
    await page.getByRole("button", { name: "Editar grupo Casa" }).press("Enter");
    const moveUp = page.getByRole("button", { name: "Subir" });

    await moveUp.press("Enter");

    await expect(page.getByRole("dialog").getByRole("status")).toHaveText("Posição 1 de 2");
    await expect(moveUp).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Editar grupo Casa" })).toBeFocused();
  });

  test("eliminar um grupo com o teclado passa o foco para o título dos favoritos", async ({ page }) => {
    await seedLocalStorage(page, lisbonFavoriteGroups([defaultFavoriteGroup(["MP"]), homeFavoriteGroup(["MP"])]));
    await page.goto("/lisboa");
    await page.getByRole("button", { name: "Editar grupo Casa" }).press("Enter");

    await page.getByRole("button", { name: "Eliminar grupo" }).press("Enter");

    await expect(page.locator(".favorites-heading").getByText("Favoritos", { exact: true })).toBeFocused();
  });

  test("eliminar o grupo com as únicas estações passa o foco para a pesquisa", async ({ page }) => {
    await seedLocalStorage(page, lisbonFavoriteGroups([defaultFavoriteGroup([]), homeFavoriteGroup(["MP"])]));
    await page.goto("/lisboa");
    await page.getByRole("button", { name: "Editar grupo Casa" }).press("Enter");

    await page.getByRole("button", { name: "Eliminar grupo" }).press("Enter");

    await expect(page.locator(".favorites-card")).toHaveCount(0);
    await expect(page.getByRole("searchbox", { name: "Estação" })).toBeFocused();
  });

  test("fechar os detalhes do mapa devolve o foco à estação", async ({ page }) => {
    await openMap3D(page);
    const station = page.getByRole("button", { name: "Estação Marquês de Pombal" });
    await station.focus();
    await page.keyboard.press("Enter");
    const details = stationDetails(page, "Marquês de Pombal");
    await details.getByRole("button", { name: "Fechar detalhes" }).press("Enter");

    await expect(details).toBeHidden();
    await expect(station).toBeFocused();
  });

  test("fechar os detalhes do mapa devolve o foco ao comboio", async ({ page }) => {
    await openMap3D(page);
    await openTrainDetailsWithKeyboard(page);

    await trainDetails(page).getByRole("button", { name: "Fechar detalhes" }).press("Enter");

    await expect(trainDetails(page)).toBeHidden();
    await expect(page.getByRole("button", { name: "Amarela, sentido Odivelas" }).first()).toBeFocused();
  });

  test("o Escape fecha os detalhes do mapa e devolve o foco", async ({ page }) => {
    await openMap3D(page);
    await openTrainDetailsWithKeyboard(page);
    await trainDetails(page).getByRole("button", { name: "Fechar detalhes" }).focus();

    await page.keyboard.press("Escape");

    await expect(trainDetails(page)).toBeHidden();
    await expect(page.getByRole("button", { name: "Amarela, sentido Odivelas" }).first()).toBeFocused();
  });

  // O componente é o mesmo nas duas redes.
  for (const path of [MARQUES_DE_POMBAL_PATH, TRINDADE_PATH]) {
    test(`as setas mudam de separador na estação (${path})`, async ({ page }) => {
      await page.goto(path);
      await page.getByRole("tab", { name: "Tempos" }).focus();

      // Nas pontas, as setas dão a volta.
      for (const { key, tabName } of [
        { key: "ArrowRight", tabName: "Localização" },
        { key: "ArrowLeft", tabName: "Tempos" },
        { key: "ArrowLeft", tabName: "Acessibilidade" },
        { key: "ArrowRight", tabName: "Tempos" },
      ]) {
        await page.keyboard.press(key);
        await expect(page.getByRole("tab", { name: tabName })).toBeFocused();
        await expect(page.getByRole("tab", { selected: true })).toHaveText(tabName);
        await expect(page.getByRole("tabpanel", { name: tabName })).toBeVisible();
      }

      // O Tab sai dos separadores em vez de passar por cada um.
      await page.keyboard.press("Tab");
      await expect(page.locator('[role="tab"]:focus')).toHaveCount(0);
    });
  }
});
