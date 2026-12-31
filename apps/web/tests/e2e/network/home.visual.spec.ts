import type { Locator, Page } from "@playwright/test";
import { mockInterruptedLines, mockLongWaitingTimes, mockPartialWaitingTimes } from "../fixtures/api-mocks";
import {
  defaultFavoriteGroup,
  homeFavoriteGroup,
  lisbonFavoriteGroups,
  networkFavoriteGroups,
  seedLocalStorage,
} from "../fixtures/storage";
import { expect, test } from "../fixtures/test";
import { expectNoHorizontalScroll, expectTargetsOfMinimumSize, expectTouchHitArea } from "../helpers/layout";
import { SCREENSHOT_TAG, waitForStableRender } from "../helpers/visual";

const MARQUES_DE_POMBAL_PATH = "/lisboa/estacoes/marques-de-pombal";
const TWO_COLUMN_WIDTHS = [981, 1024];
const SMALLEST_WIDTH_PX = 320;
/** Larguras máximas dos breakpoints em que as alterações de layout se aplicam. */
const SMALL_MOBILE_MAX_WIDTH_PX = 520;
const MOBILE_MAX_WIDTH_PX = 760;
/** Largura a partir da qual os três separadores da estação têm espaço para ficar iguais. */
const EQUAL_TABS_MIN_WIDTH_PX = 390;
const MAXIMUM_DEPARTURE_SLACK_PX = 25;
const STATIONS_BY_NETWORK = [
  { network: "Lisboa", path: "/lisboa/estacoes/rato" },
  { network: "Porto", path: "/porto/estacoes/trindade" },
];
const DEPARTURES_BY_NETWORK = [
  { network: "Lisboa", path: MARQUES_DE_POMBAL_PATH, source: "live" },
  { network: "Porto", path: "/porto/estacoes/trindade", source: "estimated" },
];
const FAVORITE_GROUPS = lisbonFavoriteGroups([
  defaultFavoriteGroup(["MP"]),
  { id: "trabalho", name: "Trabalho", stationCodes: ["MP"], icon: "work", color: "petrol" },
]);

/** Retém os pedidos de tempos até a função devolvida ser chamada. */
async function holdWaitingTimes(page: Page) {
  let releaseWaitingTimes = () => {};
  const waitingTimesReleased = new Promise<void>((resolve) => { releaseWaitingTimes = resolve; });
  await page.route("**/api/waiting/*", async (route) => {
    await waitingTimesReleased;
    await route.fallback();
  });
  return releaseWaitingTimes;
}

function elementHeight(element: Locator) {
  return element.evaluate((node) => Math.round(node.getBoundingClientRect().height));
}

async function waitForFavoriteTimes(page: Page) {
  await expect(page.getByLabel("Tempos em tempo real").first()).toContainText("1m 29s");
}

/** Tempos reais e elevadores chegam em pedidos separados. O resumo dos elevadores está escondido em mobile. */
async function waitForStationData(page: Page) {
  await expect(page.locator("article.direction.live").first()).toBeVisible();
  await expect(page.locator(".station-accessibility-overview")).toContainText("1 de 2 elevadores operacionais");
}

/** Altura do cartão e posição e tamanho de cada coluna de tempo, em relação ao cartão. */
function departureCardShape(card: Locator) {
  return card.evaluate((element) => {
    const cardBounds = element.getBoundingClientRect();
    const timeColumns = Array.from(element.querySelectorAll(".train-time"), (column) => {
      const bounds = column.getBoundingClientRect();
      return {
        left: Math.round(bounds.left - cardBounds.left),
        top: Math.round(bounds.top - cardBounds.top),
        width: Math.round(bounds.width),
        height: Math.round(bounds.height),
      };
    });
    return { height: Math.round(cardBounds.height), timeColumns };
  });
}

/** Os tempos cujo texto passa das margens da sua coluna. */
function overflowingTimes(times: Locator) {
  return times.evaluateAll((elements) => elements.flatMap((element) => {
    const textRange = document.createRange();
    textRange.selectNodeContents(element);
    const textBounds = textRange.getBoundingClientRect();
    const column = element.closest(".train-time");
    if (!column) return ["o tempo tem de estar numa coluna"];

    const columnStyle = getComputedStyle(column);
    const columnBounds = column.getBoundingClientRect();
    const contentLeft = columnBounds.left + parseFloat(columnStyle.paddingLeft);
    const contentRight = columnBounds.right - parseFloat(columnStyle.paddingRight);
    const isOverflowing = textBounds.left < contentLeft - 0.5 || textBounds.right > contentRight + 0.5;
    return isOverflowing ? [`${element.textContent}: ${textBounds.width} px em ${contentRight - contentLeft} px`] : [];
  }));
}

/** Os destinos com o texto cortado ou com uma palavra partida por duas linhas. */
function brokenDestinations(destinations: Locator) {
  return destinations.evaluateAll((elements) => elements.flatMap((element) => {
    const text = element.firstChild;
    const isCut = element.scrollHeight > element.clientHeight || element.scrollWidth > element.clientWidth;
    const hasSplitWord = Array.from((text?.textContent ?? "").matchAll(/\S+/g)).some((word) => {
      const wordRange = document.createRange();
      wordRange.setStart(text as Node, word.index);
      wordRange.setEnd(text as Node, word.index + word[0].length);
      return wordRange.getClientRects().length > 1;
    });
    return isCut || hasSplitWord ? [element.textContent] : [];
  }));
}

async function expectRemoveButtonBesideStation(page: Page) {
  const stationBox = await page.locator(".favorite-station-row .favorite-item").boundingBox();
  const removeBox = await page.getByRole("button", { name: "Remover Marquês de Pombal do grupo" }).boundingBox();
  if (!stationBox || !removeBox) throw new Error("O favorito tem de mostrar a estação e o botão de remover.");

  expect(removeBox.y + removeBox.height / 2).toBeCloseTo(stationBox.y + stationBox.height / 2, 0);
  expect(removeBox.x + removeBox.width / 2).toBeGreaterThan(stationBox.x + stationBox.width);
}

async function openDepartures(page: Page, { path, source }: { path: string; source: string }) {
  await page.goto(path);
  await expect(page.locator(`#homeView article.direction.${source}`).first()).toBeVisible();
  await waitForStableRender(page);
}

/** Margens entre os separadores e o interior da cápsula, e a largura e o corte de cada separador. */
function stationTabsShape(tabList: Locator) {
  return tabList.evaluate((element) => {
    const style = getComputedStyle(element);
    const bounds = element.getBoundingClientRect();
    const contentLeft = bounds.left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft);
    const contentRight = bounds.right - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight);
    const tabs = Array.from(element.querySelectorAll("button"));
    const tabBounds = tabs.map((tab) => tab.getBoundingClientRect());
    const spacings = tabBounds.slice(1).map((current, index) => current.left - tabBounds[index].right);
    return {
      unfilled: [
        tabBounds[0].left - contentLeft,
        contentRight - tabBounds[tabBounds.length - 1].right,
        ...spacings.map((spacing) => spacing - parseFloat(style.columnGap)),
      ],
      widths: tabBounds.map((tab) => tab.width),
      cutLabels: tabs.filter((tab) => tab.scrollWidth > tab.clientWidth).map((tab) => tab.textContent),
    };
  });
}

/** Espaços entre cartões da mesma coluna que diferem do `row-gap` da grelha. */
function unevenCardSpacings(trains: Locator) {
  return trains.evaluate((element) => {
    const rowGap = parseFloat(getComputedStyle(element).rowGap);
    const cards = Array.from(element.querySelectorAll("article.direction"), (card) => card.getBoundingClientRect());
    return cards.flatMap((card) => {
      const cardsBelow = cards.filter((other) => other.left === card.left && other.top > card.top);
      if (cardsBelow.length === 0) return [];

      const spacing = Math.min(...cardsBelow.map((other) => other.top)) - card.bottom;
      return Math.abs(spacing - rowGap) > 1 ? [`${spacing} px em vez de ${rowGap} px`] : [];
    });
  });
}

/** Em cada cartão, o espaço entre o último texto da coluna mais cheia e o fundo das colunas. */
function departureSlacks(timeRows: Locator) {
  return timeRows.evaluateAll((rows) => rows.map((row) => {
    const textWalker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
    let lastTextBottom = 0;
    while (textWalker.nextNode()) {
      const textRange = document.createRange();
      textRange.selectNodeContents(textWalker.currentNode);
      lastTextBottom = Math.max(lastTextBottom, textRange.getBoundingClientRect().bottom);
    }
    const columns = Array.from(row.querySelectorAll(".train-time"), (column) => column.getBoundingClientRect().bottom);
    return Math.max(...columns) - lastTextBottom;
  }));
}

/** Distância horizontal entre o começo do texto de "Seguir comboio" e o do tempo, na mesma coluna. */
function followLinkOffsets(links: Locator) {
  return links.evaluateAll((elements) => elements.map((element) => {
    function textLeft(content: Element) {
      const textRange = document.createRange();
      textRange.selectNodeContents(content.querySelector("span") ?? content);
      return textRange.getBoundingClientRect().left;
    }

    const time = element.closest(".train-time")?.querySelector(".time");
    return time ? Math.abs(textLeft(element) - textLeft(time)) : Number.POSITIVE_INFINITY;
  }));
}

async function mobileHeaderButtonBoxes(page: Page) {
  const header = page.locator(".mobile-app-header");
  const settingsBox = await header.locator(".settings-link").boundingBox();
  const networkBox = await header.locator(".network-switch").boundingBox();
  if (!settingsBox || !networkBox) throw new Error("O cabeçalho tem de mostrar os dois botões.");
  return [settingsBox, networkBox];
}

test.describe("alinhamento e espaçamento da estação (aspeto)", () => {
  for (const { network, path } of STATIONS_BY_NETWORK) {
    test(`os botões da estação de ${network} enchem a largura no mobile`, async ({ page, viewport }) => {
      test.skip(!viewport || viewport.width > SMALL_MOBILE_MAX_WIDTH_PX, "Só em mobile os botões enchem a largura.");
      await page.goto(path);
      await waitForStableRender(page);

      const selectedBox = await page.locator("#homeView .selected").boundingBox();
      const changeBox = await page.locator("#homeView .station-change-link").boundingBox();
      if (!selectedBox || !changeBox) throw new Error("A estação tem de mostrar os botões.");

      expect(changeBox.x).toBeCloseTo(selectedBox.x, 0);
      expect(changeBox.width).toBeCloseTo(selectedBox.width, 0);
    });
  }

  test("os separadores da estação enchem a cápsula no mobile", async ({ page, viewport }) => {
    test.skip(!viewport || viewport.width > SMALL_MOBILE_MAX_WIDTH_PX, "A cápsula só ocupa a largura em mobile.");
    await page.goto(MARQUES_DE_POMBAL_PATH);
    await waitForStableRender(page);

    const shape = await stationTabsShape(page.getByRole("tablist", { name: "Informação da estação" }));

    expect(shape.cutLabels).toEqual([]);
    for (const space of shape.unfilled) expect(Math.abs(space)).toBeLessThanOrEqual(1);
    if (viewport && viewport.width >= EQUAL_TABS_MIN_WIDTH_PX) {
      expect(Math.max(...shape.widths) - Math.min(...shape.widths)).toBeLessThanOrEqual(1);
    }
  });

  for (const departures of DEPARTURES_BY_NETWORK) {
    test(`os cartões de partidas de ${departures.network} têm o mesmo espaço entre si`, async ({ page }) => {
      await openDepartures(page, departures);

      expect(await unevenCardSpacings(page.locator("#homeView .trains"))).toEqual([]);
    });

    test(`os tempos de ${departures.network} não deixam espaço a mais no mobile`, async ({ page, viewport }) => {
      test.skip(!viewport || viewport.width > MOBILE_MAX_WIDTH_PX, "A altura mínima só foi reduzida em mobile.");
      await openDepartures(page, departures);

      const slacks = await departureSlacks(page.locator("#homeView .train-times"));

      expect(slacks.length).toBeGreaterThan(0);
      expect(Math.max(...slacks)).toBeLessThanOrEqual(MAXIMUM_DEPARTURE_SLACK_PX);
    });

    test(`o título e a origem dos tempos de ${departures.network} ficam centrados`, async ({ page }) => {
      await openDepartures(page, departures);

      const offsets = await page.locator("#homeView .direction-header").evaluateAll((headers) => {
        return headers.map((header) => {
          const [title, badge] = Array.from(header.children, (child) => child.getBoundingClientRect());
          return Math.abs(title.top + title.height / 2 - (badge.top + badge.height / 2));
        });
      });

      expect(offsets.length).toBeGreaterThan(0);
      expect(Math.max(...offsets)).toBeLessThanOrEqual(1);
    });
  }

  test("o texto de seguir comboio fica alinhado com o tempo", async ({ page }) => {
    await page.goto(MARQUES_DE_POMBAL_PATH);
    const links = page.getByRole("link", { name: "Seguir comboio" });
    await expect(links.first()).toBeVisible();
    await waitForStableRender(page);

    expect(Math.max(...await followLinkOffsets(links))).toBeLessThanOrEqual(1);
  });

  test("os botões do cabeçalho mobile são iguais em todas as páginas", async ({ page, viewport }) => {
    test.skip(!viewport || viewport.width > MOBILE_MAX_WIDTH_PX, "O cabeçalho mobile só existe até 760 px.");
    await page.goto("/lisboa");
    await waitForStableRender(page);
    const homeBoxes = await mobileHeaderButtonBoxes(page);

    for (const path of [MARQUES_DE_POMBAL_PATH, "/lisboa/linhas"]) {
      await page.goto(path);
      await waitForStableRender(page);

      expect(await mobileHeaderButtonBoxes(page), path).toEqual(homeBoxes);
    }
  });

  test("os botões da rede e das definições têm área de toque de 44 px", async ({ page, viewport, isMobile }) => {
    test.skip(!isMobile || !viewport, "Só se aplica a ecrãs táteis.");
    // Em tablet, os mesmos botões estão na barra de navegação.
    const bar = page.locator(viewport && viewport.width > MOBILE_MAX_WIDTH_PX ? ".main-menu" : ".mobile-app-header");

    for (const path of ["/lisboa", MARQUES_DE_POMBAL_PATH, "/lisboa/linhas"]) {
      await page.goto(path);
      await waitForStableRender(page);

      await expectTouchHitArea(bar.locator(".settings-link"));
      await expectTouchHitArea(bar.locator(".network-switch"));
    }
  });

  test("o botão de criar grupo é arredondado e fica numa só linha", async ({ page }) => {
    await seedLocalStorage(page, FAVORITE_GROUPS);
    await page.goto("/lisboa");
    const button = page.getByRole("button", { name: "Criar grupo" });
    await expect(button).toBeVisible();
    await waitForStableRender(page);

    const lineCount = await button.evaluate((element) => {
      const textRange = document.createRange();
      textRange.selectNodeContents(element);
      return textRange.getClientRects().length;
    });

    expect(lineCount).toBe(1);
    await expect(button).not.toHaveCSS("border-top-left-radius", "0px");
  });

  test("a lista de sugestões é arredondada e não encosta ao campo", async ({ page }) => {
    await page.goto("/lisboa");
    const searchbox = page.getByRole("searchbox", { name: "Estação" });
    await searchbox.fill("mar");
    const suggestions = page.locator(".station-suggestions");
    await expect(suggestions).toBeVisible();
    await waitForStableRender(page);

    await expect(suggestions).not.toHaveCSS("border-top-left-radius", "0px");
    const searchBox = await searchbox.boundingBox();
    const suggestionsBox = await suggestions.boundingBox();
    if (!searchBox || !suggestionsBox) throw new Error("A pesquisa tem de mostrar as sugestões.");

    expect(suggestionsBox.y - (searchBox.y + searchBox.height)).toBeGreaterThanOrEqual(1);
  });
});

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

  test("favorito com tempos reais e estimados cabe no ecrã sem scroll horizontal", async ({ page }) => {
    await page.clock.setFixedTime(new Date("2026-01-15T12:00:00Z"));
    await mockPartialWaitingTimes(page);
    await seedLocalStorage(page, FAVORITE_GROUPS);
    await page.goto("/lisboa");
    await expect(page.getByLabel("Tempos em tempo real").first()).toContainText("8m 00s");
    await expect(page.getByLabel("Tempos estimados").first()).toBeVisible();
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

  test("estação com aviso de perturbação cabe no ecrã sem scroll horizontal", async ({ page }) => {
    await mockInterruptedLines(page, ["amarela"]);
    await page.goto("/lisboa/estacoes/cidade-universitaria");
    await expect(page.locator(".results .line-disruption-warning")).toBeVisible();
    await waitForStableRender(page);

    await expectNoHorizontalScroll(page);
  });

  test("o esqueleto e o comboio têm a forma dos cartões finais", async ({ page }) => {
    const releaseWaitingTimes = await holdWaitingTimes(page);
    await page.goto(MARQUES_DE_POMBAL_PATH);

    // O primeiro cartão é o do comboio; os cinzentos à vista são filhos diretos da lista.
    const skeletonCard = page.locator(".departure-cards-skeleton > .departure-card-skeleton").first();
    await expect(skeletonCard).toBeVisible();
    await expect(page.locator(".waiting-scene")).toBeVisible();
    await waitForStableRender(page);
    const headerBlocks = skeletonCard.locator(".direction-header .skeleton-block");
    await expect(headerBlocks).toHaveCount(2);
    for (const headerBlock of await headerBlocks.all()) {
      await expect(headerBlock).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    }
    const skeletonShape = await departureCardShape(skeletonCard);
    const sceneHeight = await elementHeight(page.locator(".waiting-scene"));
    const waitingHeight = await elementHeight(page.locator(".departure-cards-skeleton"));
    await expectNoHorizontalScroll(page);

    releaseWaitingTimes();
    await waitForStationData(page);
    await waitForStableRender(page);

    const liveCard = page.locator("article.direction.live").first();
    expect(skeletonShape).toEqual(await departureCardShape(liveCard));
    expect(sceneHeight).toBe(await elementHeight(liveCard));
    // A 320 px, o título "Sentido - Santa Apolónia" passa a duas linhas, o que o esqueleto não pode prever.
    if ((page.viewportSize()?.width ?? 0) > SMALLEST_WIDTH_PX) {
      expect(waitingHeight).toBe(await elementHeight(page.locator("#homeView .trains")));
    }
  });

  test("um favorito com sentido guardado não muda de altura quando chegam os tempos", async ({ page }) => {
    const releaseWaitingTimes = await holdWaitingTimes(page);
    await seedLocalStorage(page, lisbonFavoriteGroups([homeFavoriteGroup(["MP"], { MP: "Amarela toward-start" })]));
    await page.goto("/lisboa");
    const favoriteRow = page.locator(".favorite-station-row");
    await expect(favoriteRow.locator(".waiting-mini-track")).toBeVisible();
    await waitForStableRender(page);
    const waitingHeight = await elementHeight(favoriteRow);
    const listHeight = await elementHeight(page.locator(".favorites-card"));
    await expectNoHorizontalScroll(page);

    releaseWaitingTimes();
    await waitForFavoriteTimes(page);
    await waitForStableRender(page);

    expect(await elementHeight(favoriteRow)).toBe(waitingHeight);
    expect(await elementHeight(page.locator(".favorites-card"))).toBe(listHeight);
  });

  test("cada tempo de partida cabe na sua coluna", async ({ page }) => {
    await mockLongWaitingTimes(page);
    await page.goto(MARQUES_DE_POMBAL_PATH);
    await waitForStationData(page);
    const times = page.locator("#homeView article.direction.live .time");
    await expect(times.first()).toHaveText("11m 29s");
    await waitForStableRender(page);

    expect(await overflowingTimes(times)).toEqual([]);
    // Com o resumo da estação ao lado, é nestas larguras que as colunas de tempo ficam mais estreitas.
    for (const width of TWO_COLUMN_WIDTHS) {
      await page.setViewportSize({ width, height: 800 });
      expect(await overflowingTimes(times), `a ${width} px`).toEqual([]);
    }
  });

  for (const { network, path, networkId, stationCode } of [
    { network: "Lisboa", path: "/lisboa", networkId: "lisbon", stationCode: "MP" },
    { network: "Porto", path: "/porto", networkId: "porto", stationCode: "P5726" },
  ] as const) {
    test(`os destinos dos favoritos de ${network} mostram-se por inteiro`, async ({ page }) => {
      // De madrugada, o Porto tem esperas com mais de 10 minutos, que deixam menos largura ao destino.
      await page.clock.setFixedTime(new Date("2026-01-15T06:16:00Z"));
      await seedLocalStorage(page, networkFavoriteGroups(networkId, [defaultFavoriteGroup([stationCode])]));
      await page.goto(path);
      const destinations = page.locator(".favorite-direction-time__destination");
      await expect(destinations.first()).toBeVisible();
      await waitForStableRender(page);

      expect(await brokenDestinations(destinations)).toEqual([]);
      await expectNoHorizontalScroll(page);
    });
  }

  test("o botão de remover fica na fila do nome enquanto os tempos carregam e depois", async ({ page }) => {
    const releaseWaitingTimes = await holdWaitingTimes(page);
    await seedLocalStorage(page, lisbonFavoriteGroups([defaultFavoriteGroup(["MP"])]));
    await page.goto("/lisboa");
    await expect(page.locator(".waiting-mini-track")).toBeVisible();
    await waitForStableRender(page);

    await expectRemoveButtonBesideStation(page);

    releaseWaitingTimes();
    await waitForFavoriteTimes(page);
    await expectRemoveButtonBesideStation(page);
  });

  test("alvos do início com o tamanho mínimo", async ({ page, isMobile }) => {
    await seedLocalStorage(page, FAVORITE_GROUPS);
    await page.goto("/lisboa");
    await waitForFavoriteTimes(page);
    await waitForStableRender(page);

    await expectTargetsOfMinimumSize(page.locator("#homeView"), isMobile);

    await page.getByRole("searchbox", { name: "Estação" }).fill("mar");
    await expect(page.locator(".station-suggestions")).toContainText("Martim Moniz");
    await expectTargetsOfMinimumSize(page.locator(".station-suggestions"), isMobile);
  });

  test("o diálogo de editar grupo cabe no ecrã, com alvos do tamanho mínimo", async ({ page, isMobile }) => {
    await seedLocalStorage(page, FAVORITE_GROUPS);
    await page.goto("/lisboa");
    await page.getByRole("button", { name: "Editar grupo Trabalho" }).click();
    const dialog = page.getByRole("dialog", { name: "Editar grupo" });
    await expect(dialog).toBeVisible();
    // Durante a animação de entrada, o `transform` dá medidas fracionadas.
    await dialog.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));

    await expectTargetsOfMinimumSize(dialog, isMobile);
    await expectNoHorizontalScroll(page);
    const bodyOverflow = await dialog.locator(".favorite-group-dialog__body")
      .evaluate((element) => element.scrollWidth - element.clientWidth);
    expect(bodyOverflow, "o diálogo não deve ter scroll horizontal").toBeLessThanOrEqual(0);
    const dialogBox = await dialog.boundingBox();
    const viewport = page.viewportSize();
    if (!dialogBox || !viewport) throw new Error("O diálogo tem de estar visível.");
    expect(dialogBox.y).toBeGreaterThanOrEqual(0);
    expect(dialogBox.y + dialogBox.height).toBeLessThanOrEqual(viewport.height);
  });

  test("alvos da estação com o tamanho mínimo", async ({ page, isMobile }) => {
    await page.goto(MARQUES_DE_POMBAL_PATH);
    // Os botões "Seguir comboio" só aparecem com os tempos reais; medir antes disso dava um falso resultado.
    await expect(page.getByRole("link", { name: "Seguir comboio" }).first()).toBeVisible();
    await waitForStableRender(page);

    await expectTargetsOfMinimumSize(page.locator("#homeView"), isMobile);
  });

  test("alvos do pop-up de guardar com o tamanho mínimo", async ({ page, isMobile }) => {
    await page.goto(MARQUES_DE_POMBAL_PATH);
    await waitForStationData(page);
    await page.locator(".results").getByRole("button", { name: "Guardar estação" }).click();
    const dialog = page.getByRole("dialog", { name: "Guardar estação" });
    await expect(dialog).toBeVisible();
    // Durante a animação de entrada, o `transform` dá medidas fracionadas (43,99 px em vez de 44).
    await dialog.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));

    await expectTargetsOfMinimumSize(dialog, isMobile);
  });
});
