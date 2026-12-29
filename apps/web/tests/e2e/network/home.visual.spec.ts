import type { Locator, Page } from "@playwright/test";
import { mockInterruptedLines, mockLongWaitingTimes, mockPartialWaitingTimes } from "../fixtures/api-mocks";
import { defaultFavoriteGroup, lisbonFavoriteGroups, networkFavoriteGroups, seedLocalStorage } from "../fixtures/storage";
import { expect, test } from "../fixtures/test";
import { expectNoHorizontalScroll, expectTargetsOfMinimumSize } from "../helpers/layout";
import { SCREENSHOT_TAG, waitForStableRender } from "../helpers/visual";

const MARQUES_DE_POMBAL_PATH = "/lisboa/estacoes/marques-de-pombal";
const TWO_COLUMN_WIDTHS = [981, 1024];
const FAVORITE_GROUPS = lisbonFavoriteGroups([
  defaultFavoriteGroup(["MP"]),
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

  test("o esqueleto das partidas tem a forma dos cartões finais", async ({ page }) => {
    let releaseWaitingTimes = () => {};
    const waitingTimesReleased = new Promise<void>((resolve) => { releaseWaitingTimes = resolve; });
    await page.route("**/api/waiting/*", async (route) => {
      await waitingTimesReleased;
      await route.fallback();
    });
    await page.goto(MARQUES_DE_POMBAL_PATH);

    const skeletonCard = page.locator(".departure-card-skeleton").first();
    await expect(skeletonCard).toBeVisible();
    await waitForStableRender(page);
    const headerBlocks = skeletonCard.locator(".direction-header .skeleton-block");
    await expect(headerBlocks).toHaveCount(2);
    for (const headerBlock of await headerBlocks.all()) {
      await expect(headerBlock).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
    }
    const skeletonShape = await departureCardShape(skeletonCard);

    releaseWaitingTimes();
    await waitForStationData(page);
    await waitForStableRender(page);

    expect(skeletonShape).toEqual(await departureCardShape(page.locator("article.direction.live").first()));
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
    let releaseWaitingTimes = () => {};
    const waitingTimesReleased = new Promise<void>((resolve) => { releaseWaitingTimes = resolve; });
    await page.route("**/api/waiting/*", async (route) => {
      await waitingTimesReleased;
      await route.fallback();
    });
    await seedLocalStorage(page, lisbonFavoriteGroups([defaultFavoriteGroup(["MP"])]));
    await page.goto("/lisboa");
    await expect(page.locator(".favorite-times")).toContainText("…");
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
