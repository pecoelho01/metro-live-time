import type { Locator, Page } from "@playwright/test";
import { mockApiFailure, mockDenseNetwork, mockInterruptedLines, mockLineStatuses } from "../fixtures/api-mocks";
import { expect, SERVICE_HOURS_INSTANT, test } from "../fixtures/test";
import { expectGlass, expectNoNestedGlass, expectOpaqueSurface } from "../helpers/glass";
import { expectNoOverlap } from "../helpers/layout";
import {
  clickYellowTrain,
  coveredStations,
  diagramStationHitArea,
  diagramTrains,
  distance,
  elementCenter,
  emulateMouseWheelDelta,
  emulateTrackpadWheelDelta,
  expectWholeNetworkVisible,
  mapScrollPosition,
  mapTrains,
  openDiagram,
  openMap3D,
  openTrainDetailsWithKeyboard,
  recordWheelPrevention,
  stationButton,
  stationDetails,
  tapAt,
  trainDetails,
  waitForCameraToStop,
  zoomIn3D,
} from "../helpers/map";

// Limite de segurança para descer o zoom até ao mínimo, que depende do tamanho do ecrã.
const MAXIMUM_ZOOM_OUT_CLICKS = 12;
// O browser arredonda a posição do scroll, por isso o ponto debaixo do cursor pode mudar até cerca de um píxel.
const MAXIMUM_ZOOM_ANCHOR_DRIFT_PX = 2;
/** Até esta largura, o mapa 3D não tem botões de zoom. */
const COMPACT_SCREEN_WIDTH_PX = 760;
/** Ecrãs pequenos, incluindo um iPhone com as barras do Safari (390 × 664). */
const SMALL_SCREENS = [{ width: 320, height: 568 }, { width: 390, height: 664 }];
/**
 * Correspondências, um terminal, a Bela Vista (o ponto ficava sob o canto de outro alvo) e quatro estações que, num
 * telemóvel, têm o centro por baixo do alvo de uma vizinha. Em dois grupos, porque sem GPU cada estação demora cerca
 * de 3 s e as dez não cabem no prazo de um só teste.
 */
const TAPPED_STATION_GROUPS = [
  ["Alameda", "Baixa-Chiado", "Marquês de Pombal", "Campo Grande", "Bela Vista"],
  ["Rato", "Rossio", "Restauradores", "Parque", "Intendente"],
];
// A esta distância de qualquer outro alvo, o centro de um comboio só pode ser para ele.
const MINIMUM_FREE_TRAIN_DISTANCE_PX = 10;
/** Telemóveis deitados. */
const SHORT_SCREENS = [{ width: 844, height: 390 }, { width: 667, height: 375 }, { width: 568, height: 320 }];
const LINE_NOTICE_SCREENS = [
  ...SMALL_SCREENS,
  { width: 844, height: 390 },
  { width: 1024, height: 600 },
  { width: 1280, height: 800 },
];
/** Desktops baixos: o resumo aberto e os avisos não cabem um por cima do outro. */
const SHORT_DESKTOP_SCREENS = [{ width: 1024, height: 600 }, { width: 1366, height: 650 }];
/** Um estado diferente em três linhas, um deles não reconhecido e com um título de duas linhas. */
const THREE_DIFFERENT_STATUSES = {
  azul: "Comboios a circular com paragens prolongadas em várias estações",
  amarela: "Circulação com atrasos",
  verde: "Circulação interrompida",
};
const DATA_FAILURE_WAIT_MS = 60_000;

const FOLLOWED_TRAIN_PATH = "/lisboa/mapa?comboio=Amarela%7Ctoward-start%7COD%7C1A&estacao=MP";
const MISSING_TRAIN_PATH = "/lisboa/mapa?comboio=Amarela%7Ctoward-start%7COD%7C9Z&estacao=MP";

test.describe("mapa da rede", () => {
  test("filtra os comboios por linha", async ({ page }) => {
    await openMap3D(page);
    const filters = page.locator(".network-map__filters");
    await expect(mapTrains(page)).toHaveCount(12);

    await filters.getByRole("button", { name: "Azul" }).click();

    await expect(filters.getByRole("button", { name: "Azul" })).toHaveAttribute("aria-pressed", "true");
    await expect(filters.getByRole("button", { name: "Todas" })).toHaveAttribute("aria-pressed", "false");
    await expect(mapTrains(page)).toHaveCount(6);
    await expect(page.locator(".map-live-metric")).toHaveText("6comboios na Azul");
    await expect(stationButton(page, "Alameda")).toHaveCount(0);
  });

  test("os controlos, o resumo e os detalhes são de vidro, sem vidro sobre vidro", async ({ page }) => {
    await openMap3D(page);
    await expectGlass(page.locator(".network-map__filters"));
    await expectGlass(page.locator(".network-map__zoom"));
    await expectGlass(page.getByRole("region", { name: "Resumo operacional" }));

    await expectOpaqueSurface(page.locator(".network-map__attribution"));

    await openTrainDetailsWithKeyboard(page);
    await expectGlass(trainDetails(page));
    await expectNoNestedGlass(page);
  });

  for (const viewport of LINE_NOTICE_SCREENS) {
    const size = `${viewport.width} × ${viewport.height}`;
    test(`em ${size}, o aviso de interrupção não tapa os controlos, o resumo nem a navegação`, async ({ page }) => {
      await mockInterruptedLines(page, ["verde"]);
      await page.setViewportSize(viewport);
      await openMap3D(page);

      const notice = page.locator(".network-map__line-notices");
      await expect(notice).toBeInViewport({ ratio: 1 });
      await expectOpaqueSurface(notice);
      await expectNoOverlap(notice, page.locator(".network-map__filters"));
      await expectNoOverlap(notice, page.getByRole("group", { name: "Zoom do mapa" }));
      await expectNoOverlap(notice, page.getByRole("region", { name: "Resumo operacional" }));
      await expectNoOverlap(notice, page.getByRole("navigation", { name: "Menu principal" }));
    });
  }

  for (const viewport of SHORT_DESKTOP_SCREENS) {
    const size = `${viewport.width} × ${viewport.height}`;
    test(`em ${size}, o resumo aberto não tapa os avisos, mesmo com todos ao mesmo tempo`, async ({ page }) => {
      await page.clock.install({ time: SERVICE_HOURS_INSTANT });
      await mockLineStatuses(page, THREE_DIFFERENT_STATUSES);
      await page.setViewportSize(viewport);
      await openDiagram(page);
      const summary = page.getByRole("region", { name: "Resumo operacional" });
      await expect(summary.locator(".map-elevator-metric")).toBeVisible();
      await expect(page.locator(".network-map__line-notices li")).toHaveCount(3);

      await mockApiFailure(page, "status");
      await mockApiFailure(page, "waiting");
      await page.clock.fastForward(DATA_FAILURE_WAIT_MS);

      const notices = page.locator(".network-map__notices");
      await expect(notices).toContainText("Último estado conhecido das linhas");
      await expect(notices).toContainText("Sem tempo real.");
      await expect(summary.getByRole("button", { name: /comboios/ })).toHaveAttribute("aria-expanded", "true");
      await expect(notices).toBeInViewport({ ratio: 1 });
      await expectNoOverlap(notices, summary);
      await expectNoOverlap(notices, page.locator(".network-map__filters"));
      await expectNoOverlap(notices, page.getByRole("group", { name: "Zoom do mapa" }));
    });
  }

  for (const viewport of [{ width: 768, height: 1024 }, { width: 1024, height: 600 }]) {
    const size = `${viewport.width} × ${viewport.height}`;
    test(`em ${size}, cabem os avisos, o resumo aberto e os detalhes de um comboio`, async ({ page }) => {
      await mockLineStatuses(page, THREE_DIFFERENT_STATUSES);
      await page.setViewportSize(viewport);
      await openMap3D(page);
      const notices = page.locator(".network-map__line-notices");
      const summary = page.getByRole("region", { name: "Resumo operacional" });
      await expect(notices.getByRole("listitem")).toHaveCount(3);
      await expect(summary.getByRole("button", { name: /comboios/ })).toHaveAttribute("aria-expanded", "true");

      await openTrainDetailsWithKeyboard(page);

      await expect(trainDetails(page)).toBeVisible();
      await expectNoOverlap(notices, trainDetails(page));
      await expectNoOverlap(notices, summary);
      await expectNoOverlap(summary, trainDetails(page));
    });
  }

  for (const viewport of [{ width: 320, height: 568 }, { width: 844, height: 390 }]) {
    const size = `${viewport.width} × ${viewport.height}`;
    test(`em ${size}, o aviso de interrupção não tapa os detalhes de um comboio`, async ({ page }) => {
      await mockInterruptedLines(page, ["verde"]);
      await page.setViewportSize(viewport);
      await openMap3D(page);
      const notice = page.locator(".network-map__line-notices");
      await expect(notice).toBeVisible();

      await openTrainDetailsWithKeyboard(page);

      await expect(trainDetails(page)).toBeVisible();
      await expect(notice).toBeVisible();
      await expectNoOverlap(notice, trainDetails(page));
    });
  }

  test("em 320 × 568, com uma interrupção e sem tempo real, os detalhes não tapam o aviso das linhas", async ({ page }) => {
    await mockInterruptedLines(page, ["verde"]);
    await page.clock.install({ time: SERVICE_HOURS_INSTANT });
    await page.setViewportSize({ width: 320, height: 568 });
    await openMap3D(page);
    await openTrainDetailsWithKeyboard(page);

    await mockApiFailure(page, "waiting");
    await page.clock.fastForward(DATA_FAILURE_WAIT_MS);

    await expect(trainDetails(page)).toContainText("Sem tempo real.");
    const notice = page.locator(".network-map__line-notices");
    await expect(notice).toBeVisible();
    await expectNoOverlap(notice, trainDetails(page));
    // O cartão já diz que não há tempo real: o estado geral não pode ficar meio tapado por ele.
    await expectNoOverlap(page.locator(".network-map__notices"), trainDetails(page));
  });

  for (const viewport of [...SMALL_SCREENS, ...SHORT_SCREENS]) {
    const size = `${viewport.width} × ${viewport.height}`;
    test(`em ${size}, os detalhes não tapam os controlos, o resumo nem a navegação`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await openMap3D(page);
      await openTrainDetailsWithKeyboard(page);

      const details = trainDetails(page);
      await expect(details).toBeVisible();
      await expectNoOverlap(details, page.getByRole("group", { name: "Zoom do mapa" }));
      await expectNoOverlap(details, page.locator(".network-map__filters"));
      await expectNoOverlap(details, page.getByRole("navigation", { name: "Menu principal" }));
      // O que não cabe ao lado dos detalhes sai do ecrã até os fechar: os créditos ao alto, o resumo deitado.
      const summary = page.getByRole("region", { name: "Resumo operacional" });
      const credits = page.locator(".network-map__attribution");
      const isShort = SHORT_SCREENS.includes(viewport);
      await expect(isShort ? summary : credits).toBeHidden();
      await expectNoOverlap(details, isShort ? credits : summary);

      await page.getByRole("button", { name: "Fechar detalhes" }).click();
      await expect(summary).toBeVisible();
      await expect(credits).toBeVisible();
    });
  }

  for (const viewport of SHORT_SCREENS) {
    const size = `${viewport.width} × ${viewport.height}`;
    test(`em ${size}, os controlos continuam no ecrã e sem se taparem com os detalhes abertos`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await openMap3D(page);
      await openTrainDetailsWithKeyboard(page);
      await expect(trainDetails(page)).toBeVisible();

      const zoom = page.getByRole("group", { name: "Zoom do mapa" });
      const filters = page.locator(".network-map__filters");
      for (const button of await zoom.getByRole("button").all()) {
        await expect(button).toBeInViewport({ ratio: 1 });
      }
      await expect(page.getByRole("button", { name: "Fechar detalhes" })).toBeInViewport({ ratio: 1 });
      await expectNoOverlap(zoom, filters);

      await page.getByRole("button", { name: "Fechar detalhes" }).click();
      const summary = page.getByRole("region", { name: "Resumo operacional" });
      await expectNoOverlap(zoom, filters);
      await expectNoOverlap(zoom, summary);
      await expectNoOverlap(filters, summary);
    });
  }

  for (const viewport of [...SMALL_SCREENS, ...SHORT_SCREENS]) {
    const size = `${viewport.width} × ${viewport.height}`;
    test(`em ${size}, os detalhes não tapam a estação escolhida`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await openMap3D(page);

      // Com o teclado, porque num ecrã estreito o ponto pode começar por baixo dos controlos.
      await stationButton(page, "Alameda").focus();
      await page.keyboard.press("Enter");

      await expect(stationDetails(page, "Alameda")).toBeVisible();
      await waitForCameraToStop(page, 0.5);
      const station = await elementCenter(stationButton(page, "Alameda"));
      const details = await stationDetails(page, "Alameda").boundingBox();
      expect(station.x).toBeGreaterThan(0);
      expect(station.y).toBeGreaterThan(0);
      // Num ecrã baixo, os detalhes ficam numa coluna à direita; nos outros, no fundo.
      if (SHORT_SCREENS.includes(viewport)) {
        expect(station.x).toBeLessThan(details!.x);
        expect(station.y).toBeLessThan(viewport.height);
      } else {
        expect(station.x).toBeLessThan(viewport.width);
        expect(station.y).toBeLessThan(details!.y);
      }
    });
  }

  for (const viewport of [...SMALL_SCREENS, ...SHORT_SCREENS]) {
    const size = `${viewport.width} × ${viewport.height}`;
    test(`em ${size}, a rede abre e centra-se inteira, sem estações tapadas`, async ({ page, hasTouch }) => {
      await page.setViewportSize(viewport);
      await openMap3D(page);
      expect(await coveredStations(page), "ao abrir").toEqual([]);

      // Um toque a sério, que num telemóvel também recolhe os créditos. Ao longe, um toque num comboio junto a uma
      // estação é para a estação.
      await tapAt(page, await elementCenter(stationButton(page, "Alameda")), hasTouch);
      await expect(stationDetails(page, "Alameda")).toBeVisible();
      await page.getByRole("button", { name: "Centrar a rede" }).click();
      await waitForCameraToStop(page, 0.5);

      expect(await coveredStations(page), "com os detalhes abertos").toEqual([]);
    });
  }

  for (const viewport of [...SMALL_SCREENS, ...SHORT_SCREENS]) {
    test(`em ${viewport.width} × ${viewport.height}, todas as linhas cabem nos filtros sem deslizar`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await openMap3D(page);

      const filters = page.locator(".network-map__filters");
      expect(await filters.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);
      await expect(filters.getByRole("button", { name: "Vermelha" })).toBeInViewport({ ratio: 1 });
      await expect(page.getByRole("button", { name: "Aumentar zoom" })).toBeHidden();
    });
  }

  for (const viewport of [...SMALL_SCREENS, ...SHORT_SCREENS]) {
    test(`em ${viewport.width} × ${viewport.height}, o resumo filtrado pela Vermelha não tapa os filtros nem o zoom`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await openMap3D(page);
      const filters = page.locator(".network-map__filters");

      await filters.getByRole("button", { name: "Vermelha" }).click();

      const summary = page.getByRole("region", { name: "Resumo operacional" });
      await expect(summary).toContainText("comboios na Vermelha");
      await expectNoOverlap(summary, filters);
      await expectNoOverlap(summary, page.getByRole("group", { name: "Zoom do mapa" }));
    });
  }

  test("ao rodar o telemóvel, a rede volta a caber no ecrã", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 664 });
    await openMap3D(page);

    await page.setViewportSize({ width: 844, height: 390 });

    await expect.poll(() => coveredStations(page)).toEqual([]);
  });

  test("rodar o telemóvel não tira a pessoa do sítio que escolheu", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 664 });
    await openMap3D(page, "/lisboa/mapa?estacao=AM");
    async function stationDistance() {
      return distance(await elementCenter(stationButton(page, "Alameda")), await elementCenter(stationButton(page, "Saldanha")));
    }
    const initialDistance = await stationDistance();

    await page.setViewportSize({ width: 844, height: 390 });
    await waitForCameraToStop(page, 0.5);

    await expect(stationButton(page, "Alameda")).toBeInViewport();
    // A rede inteira deixaria as duas estações dezenas de vezes mais próximas.
    expect(await stationDistance()).toBeGreaterThan(initialDistance * 0.4);
  });

  test("num telemóvel, o resumo e os detalhes fecham-se um ao outro", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 664 });
    await openMap3D(page);
    const toggle = page.getByRole("region", { name: "Resumo operacional" }).getByRole("button", { name: /comboios/ });
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");

    await openTrainDetailsWithKeyboard(page);
    await expect(trainDetails(page)).toBeVisible();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");

    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(trainDetails(page)).toBeHidden();
  });

  test("num telemóvel, os créditos do mapa recolhem ao tocar e voltam a abrir", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 664 });
    await openMap3D(page);
    const credits = page.getByRole("link", { name: "OpenStreetMap" });
    await expect(credits).toBeVisible();

    await page.locator(".maplibregl-canvas").click({ position: { x: 300, y: 520 } });
    await expect(credits).toBeHidden();

    await page.getByRole("button", { name: "Créditos do mapa" }).click();
    await expect(credits).toBeVisible();
  });

  test("dois toques seguidos aproximam o mapa", { tag: "@todos-dispositivos" }, async ({ page, hasTouch }) => {
    test.skip(!hasTouch, "Só em ecrãs táteis.");
    await openMap3D(page);
    async function stationDistance() {
      return distance(await elementCenter(stationButton(page, "Marquês de Pombal")), await elementCenter(stationButton(page, "Saldanha")));
    }
    const initialDistance = await stationDistance();

    const point = await emptyMapPoint(page);
    await page.touchscreen.tap(point.x, point.y);
    await page.touchscreen.tap(point.x, point.y);

    // Com a vista inclinada, a distância entre estações afastadas do ponto tocado cresce menos do dobro.
    await expect.poll(stationDistance).toBeGreaterThan(initialDistance * 1.3);
    await waitForCameraToStop(page, 0.5);
    expect(await stationDistance()).toBeGreaterThan(initialDistance * 1.3);
    await expect(page.locator(".map-details")).toHaveCount(0);
  });

  test("a rede continua enquadrada depois de o mapa ficar escondido e voltar", async ({ page }) => {
    await openMap3D(page);
    const canvas = page.locator(".network-map__canvas");

    await canvas.evaluate((element) => { element.style.display = "none"; });
    await waitForMapResize(page);
    await canvas.evaluate((element) => { element.style.removeProperty("display"); });
    await waitForMapResize(page);

    await expectWholeNetworkVisible(page);
  });

  test("centrar a rede a meio da mudança para 2D acaba mesmo em 2D", async ({ page }) => {
    await openMap3D(page);
    const tilt = page.getByRole("button", { name: "Vista 3D" });
    async function stationsAfterCentering() {
      await waitForCameraToStop(page, 0.5);
      return elementCenter(stationButton(page, "Odivelas"));
    }
    await tilt.click();
    await page.getByRole("button", { name: "Centrar a rede" }).click();
    const interrupted = await stationsAfterCentering();
    await expect(tilt).toHaveAttribute("aria-pressed", "false");

    await tilt.click();
    await waitForCameraToStop(page, 0.5);
    await tilt.click();
    const uninterrupted = await stationsAfterCentering();

    expect(distance(interrupted, uninterrupted)).toBeLessThan(3);
  });

  test("depois de seguir um comboio num ecrã pequeno, centra a rede toda", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 664 });
    await openMap3D(page);
    await openTrainDetailsWithKeyboard(page);
    await expect(trainDetails(page)).toBeVisible();
    await page.getByRole("button", { name: "Fechar detalhes" }).click();

    await page.getByRole("button", { name: "Centrar a rede" }).click();

    await expectWholeNetworkVisible(page);
  });

  test("num ecrã pequeno, o resumo começa fechado, abre e fecha", { tag: "@todos-dispositivos" }, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openMap3D(page);
    const summary = page.getByRole("region", { name: "Resumo operacional" });
    const toggle = summary.getByRole("button", { name: /comboios/ });
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(toggle).toContainText("12comboios");
    await expect(summary.locator(".map-elevator-metric")).toBeHidden();

    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(summary.locator(".map-elevator-metric")).toBeVisible();

    await toggle.click();
    await expect(summary.locator(".map-elevator-metric")).toBeHidden();
  });

  test("alterna entre a vista 3D e a vista 2D", async ({ page }) => {
    await openMap3D(page);
    const tilt = page.getByRole("button", { name: "Vista 3D" });
    await expect(tilt).toHaveAttribute("aria-pressed", "true");
    // Direção, no ecrã, de uma estação para a outra: muda com a rotação e a inclinação.
    async function stationAngle() {
      const first = await elementCenter(stationButton(page, "Marquês de Pombal"));
      const second = await elementCenter(stationButton(page, "Saldanha"));
      return Math.atan2(second.x - first.x, first.y - second.y) * (180 / Math.PI);
    }
    const tiltedAngle = await stationAngle();

    await tilt.click();

    await expect(tilt).toHaveAttribute("aria-pressed", "false");
    await expect.poll(async () => Math.abs(await stationAngle() - tiltedAngle)).toBeGreaterThan(8);

    await tilt.click();

    await expect(tilt).toHaveAttribute("aria-pressed", "true");
    await expect.poll(async () => Math.abs(await stationAngle() - tiltedAngle)).toBeLessThan(1);
  });

  test("aumenta o zoom, volta a enquadrar a rede e respeita o zoom mínimo", async ({ page }) => {
    await openMap3D(page);
    async function stationDistance() {
      const first = await elementCenter(stationButton(page, "Marquês de Pombal"));
      const second = await elementCenter(stationButton(page, "Saldanha"));
      return Math.hypot(first.x - second.x, first.y - second.y);
    }
    const initialDistance = await stationDistance();

    await zoomIn3D(page);
    await expect.poll(stationDistance).toBeGreaterThan(initialDistance * 1.5);

    await page.getByRole("button", { name: "Centrar a rede" }).click();
    await expectWholeNetworkVisible(page);
    expect(await coveredStations(page)).toEqual([]);

    if (page.viewportSize()!.width <= COMPACT_SCREEN_WIDTH_PX) return;
    // Cada toque é uma animação: só se volta a tocar enquanto o mínimo não chega.
    // Num telemóvel, o zoom é com os dedos e não tem botões.
    const zoomOutButton = page.getByRole("button", { name: "Diminuir zoom" });
    await expect(async () => {
      if (await zoomOutButton.isEnabled()) await zoomOutButton.click();
      await expect(zoomOutButton).toBeDisabled({ timeout: 500 });
    }).toPass();
  });

  test("mostra e fecha os detalhes de um comboio", { tag: "@todos-dispositivos" }, async ({ page }) => {
    // Aproximado: ao longe, os comboios parados no Rato ficam por baixo da estação.
    await openMap3D(page, "/lisboa/mapa?estacao=RA");

    await clickYellowTrain(page);
    await expect(trainDetails(page)).toContainText("Amarela");
    await expect(trainDetails(page)).toContainText("Odivelas");

    await page.getByRole("button", { name: "Fechar detalhes" }).click();
    await expect(trainDetails(page)).toBeHidden();
    await expect(page.getByRole("button", { name: "Amarela, sentido Odivelas" }).last()).toBeFocused();
  });

  test("abre os detalhes de um comboio com o teclado", async ({ page }) => {
    await openMap3D(page);

    await openTrainDetailsWithKeyboard(page);

    await expect(trainDetails(page)).toContainText("Odivelas");
  });

  test("tocar numa estação abre a folha da estação e daí os tempos de espera", { tag: "@todos-dispositivos" }, async ({ page }) => {
    await openMap3D(page);

    await stationButton(page, "Alameda").click();
    const alamedaDetails = stationDetails(page, "Alameda");
    await expect(alamedaDetails.getByRole("list", { name: "Linhas" })).toContainText("Verde");
    await expect(alamedaDetails.getByRole("list", { name: "Linhas" })).toContainText("Vermelha");
    await expect(stationButton(page, "Alameda")).toHaveAttribute("aria-pressed", "true");
    // A resposta de teste não tem tempos para a Alameda: cada sentido mostra a estimativa do horário.
    await expect(alamedaDetails.getByText("Estimado", { exact: true })).toHaveCount(4);
    await expect(alamedaDetails).toContainText(/depois \d/);

    await alamedaDetails.getByRole("link", { name: "Ver tempos de espera" }).click();
    await expect(page).toHaveURL(/\/lisboa\/estacoes\/alameda$/);
  });

  test("o cartão do comboio mostra a próxima paragem e as seguintes, com tempos", async ({ page }) => {
    await openMap3D(page);

    await openTrainDetailsWithKeyboard(page);

    const details = trainDetails(page);
    await expect(details).toContainText("Em movimento");
    await expect(details).toContainText("Próxima: Marquês de Pombal1m 29s");
    const followingStops = details.getByRole("list", { name: "Paragens seguintes" }).getByRole("listitem");
    // A resposta tem previsão real em Saldanha; as outras paragens são estimadas.
    await expect(followingStops).toHaveText([/Picoascerca de \d+ minEstimado/, /Saldanha5m \d\ds/, /Campo Pequenocerca de \d+ minEstimado/]);
  });

  test("o filtro enquadra a linha e fecha o cartão que não lhe pertence", async ({ page }) => {
    await openMap3D(page);
    const filters = page.locator(".network-map__filters");
    await stationButton(page, "Alvalade").focus();
    await page.keyboard.press("Enter");
    const details = stationDetails(page, "Alvalade");
    await expect(details).toBeVisible();
    await waitForCameraToStop(page, 0.5, stationButton(page, "Alvalade"));

    await filters.getByRole("button", { name: "Verde" }).click();
    await expect(details).toBeVisible();

    await filters.getByRole("button", { name: "Azul" }).click();
    await expect(details).toBeHidden();
    await waitForCameraToStop(page, 0.5, stationButton(page, "Reboleira"));
    for (const terminal of ["Reboleira", "Santa Apolónia"]) {
      await expect(stationButton(page, terminal)).toBeInViewport();
      expect(await isUncovered(stationButton(page, terminal)), terminal).toBe(true);
    }

    await filters.getByRole("button", { name: "Todas" }).click();
    await expectWholeNetworkVisible(page);
  });

  test("o Escape fecha os detalhes e devolve o foco, exceto com um diálogo aberto", { tag: "@todos-dispositivos" }, async ({ page }) => {
    await openMap3D(page);
    const station = stationButton(page, "Marquês de Pombal");
    await station.focus();
    await page.keyboard.press("Enter");
    const details = stationDetails(page, "Marquês de Pombal");
    await expect(details).toBeVisible();

    await page.evaluate(() => {
      const dialog = document.createElement("dialog");
      dialog.open = true;
      dialog.textContent = "Diálogo de teste";
      document.body.append(dialog);
    });
    await page.keyboard.press("Escape");
    await expect(details).toBeVisible();

    await page.evaluate(() => document.querySelector("dialog")?.remove());
    // O foco sai da estação, para se ver que o Escape o devolve.
    await details.getByRole("button", { name: "Fechar detalhes" }).focus();
    await page.keyboard.press("Escape");
    await expect(details).toBeHidden();
    await expect(station).toBeFocused();

    await openTrainDetailsWithKeyboard(page);
    await page.keyboard.press("Escape");
    await expect(trainDetails(page)).toBeHidden();
  });

  test("uma ligação para um comboio segue-o e conta só os comboios da sua linha", async ({ page }) => {
    await openMap3D(page, FOLLOWED_TRAIN_PATH);

    await expect(trainDetails(page)).toContainText("Próxima: Marquês de Pombal1m 29s");
    await expect(page.locator(".map-live-metric")).toHaveText("6comboios na Amarela");
  });

  test("uma ligação para um comboio que já não existe mostra os tempos da estação e o aviso dispensa-se", async ({ page }) => {
    await openMap3D(page, MISSING_TRAIN_PATH);
    const details = stationDetails(page, "Marquês de Pombal");
    await expect(details).toContainText("Este comboio já não está disponível.");
    // O aviso não pode empurrar os primeiros tempos para fora do cartão.
    await expect(details.getByText("2m 30s")).toBeInViewport();

    await details.getByRole("button", { name: "Dispensar aviso" }).click();

    await expect(details).not.toContainText("já não está disponível");
    await expect(details).toBeVisible();
  });

  for (const stationNames of TAPPED_STATION_GROUPS) {
    test(`com a rede cheia de comboios, tocar numa estação abre essa estação (${stationNames.join(", ")})`, { tag: "@todos-dispositivos" }, async ({ page, hasTouch }) => {
      await mockDenseNetwork(page);
      await page.emulateMedia({ reducedMotion: "reduce" });
      await openMap3D(page);
      await expect.poll(() => mapTrains(page).count()).toBeGreaterThanOrEqual(40);

      for (const stationName of stationNames) {
        await waitForCameraToStop(page, 0.5);
        await tapAt(page, await elementCenter(stationButton(page, stationName)), hasTouch);

        await expect(stationDetails(page, stationName), stationName).toBeVisible();
        await page.getByRole("button", { name: "Fechar detalhes" }).click();
        await page.getByRole("button", { name: "Centrar a rede" }).click();
      }
    });
  }

  test("com a rede cheia e o mapa aproximado, tocar num comboio abre esse comboio", { tag: "@todos-dispositivos" }, async ({ page, hasTouch }) => {
    await mockDenseNetwork(page);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openMap3D(page, "/lisboa/mapa?estacao=AM");
    await expect.poll(() => mapTrains(page).count()).toBeGreaterThanOrEqual(40);
    await waitForCameraToStop(page, 0.5, stationButton(page, "Alameda"));
    const train = page.locator(".map-train").nth(await freeTrainIndex(page));
    const trainName = await train.getAttribute("aria-label");

    await tapAt(page, await elementCenter(train), hasTouch);

    await expect(train).toHaveClass(/map-train--selected/);
    await expect(trainDetails(page)).toContainText(trainName?.split(", sentido ")[1] ?? "nome em falta");
  });

  test("abre a folha de uma estação com o teclado e mostra só uma folha de cada vez", { tag: "@todos-dispositivos" }, async ({ page }) => {
    await openMap3D(page);
    await openTrainDetailsWithKeyboard(page);
    await expect(trainDetails(page)).toBeVisible();

    await stationButton(page, "Alameda").focus();
    await page.keyboard.press("Enter");

    await expect(stationDetails(page, "Alameda")).toBeVisible();
    await expect(trainDetails(page)).toBeHidden();
  });
});

// Sem WebGL, o diagrama substitui o mapa 3D e tem as mesmas ações.
test.describe("diagrama alternativo", () => {
  test("abre os detalhes de comboios e estações", { tag: "@todos-dispositivos" }, async ({ page }) => {
    await openDiagram(page);
    await expect(diagramTrains(page)).toHaveCount(12);

    await clickYellowTrain(page);
    await expect(trainDetails(page)).toContainText("Odivelas");
    await page.getByRole("button", { name: "Fechar detalhes" }).click();
    await expect(page.getByRole("button", { name: "Amarela, sentido Odivelas" }).last()).toBeFocused();

    await diagramStationHitArea(page, "Alameda").click();
    await expect(stationDetails(page, "Alameda")).toBeVisible();
  });

  for (const viewport of SMALL_SCREENS) {
    test(`em ${viewport.width} × ${viewport.height}, o resumo filtrado cabe ao lado do zoom`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await openDiagram(page);

      await page.locator(".network-map__filters").getByRole("button", { name: "Vermelha" }).click();

      const toggle = page.getByRole("region", { name: "Resumo operacional" }).getByRole("button", { name: /comboios na Vermelha/ });
      await expectNoOverlap(toggle, page.getByRole("group", { name: "Zoom do mapa" }));
      await expectNoOverlap(toggle, page.locator(".network-map__filters"));
      expect(await toggle.evaluate((button) => button.scrollWidth - button.clientWidth)).toBeLessThanOrEqual(0);
    });
  }

  test("o filtro fecha o comboio de outra linha, mostra a escolhida e volta à rede", async ({ page }) => {
    await openDiagram(page);
    const filters = page.locator(".network-map__filters");
    const initialScroll = await mapScrollPosition(page);
    await clickYellowTrain(page);
    await expect(trainDetails(page)).toContainText("Próxima:");

    await filters.getByRole("button", { name: "Vermelha" }).click();
    await expect(trainDetails(page)).toBeHidden();
    await expect.poll(() => mapScrollPosition(page)).not.toEqual(initialScroll);
    await expect(stationButton(page, "Aeroporto")).toBeInViewport();

    await filters.getByRole("button", { name: "Todas" }).click();
    await expect.poll(() => mapScrollPosition(page)).toEqual(initialScroll);
  });

  test("aumenta o zoom, volta a enquadrar a rede e respeita o zoom mínimo", async ({ page }) => {
    await openDiagram(page);
    const mapDiagram = page.locator(".network-map__svg");
    const initialWidth = (await mapDiagram.boundingBox())?.width ?? 0;

    await page.getByRole("button", { name: "Aumentar zoom" }).click();
    await expect.poll(async () => (await mapDiagram.boundingBox())?.width ?? 0).toBeGreaterThan(initialWidth);

    await page.getByRole("button", { name: "Centrar a rede" }).click();
    await expect.poll(async () => Math.round((await mapDiagram.boundingBox())?.width ?? 0))
      .toBe(Math.round(initialWidth));

    const zoomOutButton = page.getByRole("button", { name: "Diminuir zoom" });
    for (let click = 0; click < MAXIMUM_ZOOM_OUT_CLICKS && await zoomOutButton.isEnabled(); click += 1) {
      await zoomOutButton.click();
    }
    await expect(zoomOutButton).toBeDisabled();
  });
});

test.describe("roda do rato e trackpad no mapa", () => {
  test.skip(({ isMobile }) => isMobile, "Os dispositivos móveis emulados não têm roda do rato.");

  test("um gesto no trackpad desloca o mapa uma só vez, sem mover a página", async ({ page }) => {
    await emulateTrackpadWheelDelta(page);
    await openZoomedMap(page);
    await moveMouseOverMap(page);
    const wheelPrevention = await recordWheelPrevention(page);
    const initialPosition = await mapScrollPosition(page);

    await page.mouse.wheel(30, 25);

    await expect.poll(wheelPrevention).toEqual([true]);
    const finalPosition = await mapScrollPosition(page);
    expect(finalPosition.left - initialPosition.left).toBeCloseTo(30, 0);
    expect(finalPosition.top - initialPosition.top).toBeCloseTo(25, 0);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });

  test("um deslize vertical rápido no trackpad desloca o mapa sem mudar o zoom", async ({ page }) => {
    await emulateTrackpadWheelDelta(page);
    await openZoomedMap(page);
    await moveMouseOverMap(page);
    const wheelPrevention = await recordWheelPrevention(page);
    const initialWidth = (await mapBounds(page)).width;
    const initialPosition = await mapScrollPosition(page);

    await page.mouse.wheel(0, 85);
    await page.mouse.wheel(0, -40);

    await expect.poll(wheelPrevention).toEqual([true, true]);
    const finalPosition = await mapScrollPosition(page);
    expect(finalPosition.top - initialPosition.top).toBeCloseTo(45, 0);
    expect((await mapBounds(page)).width).toBe(initialWidth);
  });

  test("Shift + roda desloca o mapa na horizontal", async ({ page }) => {
    await emulateMouseWheelDelta(page);
    await openZoomedMap(page);
    await moveMouseOverMap(page);
    const wheelPrevention = await recordWheelPrevention(page);
    const initialWidth = (await mapBounds(page)).width;
    const initialPosition = await mapScrollPosition(page);

    await page.keyboard.down("Shift");
    await page.mouse.wheel(0, 100);
    await page.keyboard.up("Shift");

    await expect.poll(wheelPrevention).toEqual([true]);
    const finalPosition = await mapScrollPosition(page);
    expect(finalPosition.left - initialPosition.left).toBeCloseTo(100, 0);
    expect(finalPosition.top).toBe(initialPosition.top);
    expect((await mapBounds(page)).width).toBe(initialWidth);
  });

  test("o zoom com a roda mantém o ponto debaixo do cursor", async ({ page }) => {
    await emulateMouseWheelDelta(page);
    await openZoomedMap(page);
    const cursor = await moveMouseOverMap(page);
    const wheelPrevention = await recordWheelPrevention(page);
    const initialMap = await mapBounds(page);

    await page.mouse.wheel(0, -100);

    await expect.poll(wheelPrevention).toEqual([true]);
    await expect.poll(async () => (await mapBounds(page)).width).toBeGreaterThan(initialMap.width);
    const finalMap = await mapBounds(page);
    const scaleChange = finalMap.width / initialMap.width;
    const anchorX = finalMap.x + (cursor.x - initialMap.x) * scaleChange;
    const anchorY = finalMap.y + (cursor.y - initialMap.y) * scaleChange;
    expect(Math.abs(anchorX - cursor.x)).toBeLessThan(MAXIMUM_ZOOM_ANCHOR_DRIFT_PX);
    expect(Math.abs(anchorY - cursor.y)).toBeLessThan(MAXIMUM_ZOOM_ANCHOR_DRIFT_PX);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });
});

/** O centro da estação não está por baixo de um controlo. */
function isUncovered(station: Locator) {
  return station.evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    return Boolean(document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)?.closest(".map-marker"));
  });
}

/** Posição, entre os comboios, de um que esteja no ecrã, à vista e afastado dos outros alvos. */
async function freeTrainIndex(page: Page) {
  const index = await page.evaluate((minimumDistance) => {
    function center(element: Element) {
      const bounds = element.getBoundingClientRect();
      return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
    }
    const markers = Array.from(document.querySelectorAll(".map-station, .map-train"));
    return Array.from(document.querySelectorAll(".map-train")).findIndex((train) => {
      const { x, y } = center(train);
      const isOnTop = document.elementFromPoint(x, y)?.closest(".map-station, .map-train") === train;
      return isOnTop && markers.every((marker) => (
        marker === train || Math.hypot(center(marker).x - x, center(marker).y - y) > minimumDistance
      ));
    });
  }, MINIMUM_FREE_TRAIN_DISTANCE_PX);
  if (index < 0) throw new Error("Não há nenhum comboio afastado dos outros alvos.");
  return index;
}

/** Com o mapa ampliado e centrado, há espaço para o deslocar em todas as direções. */
/** Ponto do mapa 3D longe das estações, dos comboios e dos controlos. */
/** O MapLibre só reage à mudança de tamanho até 50 ms depois de o browser o avisar. */
async function waitForMapResize(page: Page) {
  await page.evaluate(() => new Promise((resolve) => { window.setTimeout(resolve, 200); }));
}

async function emptyMapPoint(page: Page) {
  const point = await page.evaluate(() => {
    const margin = 40;
    const step = 20;
    for (let y = window.innerHeight - margin; y > margin; y -= step) {
      for (let x = margin; x < window.innerWidth - margin; x += step) {
        const isEmpty = [[0, 0], [-margin, 0], [margin, 0], [0, -margin], [0, margin]].every(([left, top]) => (
          document.elementFromPoint(x + left, y + top)?.matches(".maplibregl-canvas")
        ));
        if (isEmpty) return { x, y };
      }
    }
    return null;
  });
  if (!point) throw new Error("O mapa não tem nenhum ponto livre.");
  return point;
}

async function openZoomedMap(page: Page) {
  await openDiagram(page);
  const initialMap = await mapBounds(page);
  await page.getByRole("button", { name: "Aumentar zoom" }).click();
  await expect.poll(async () => (await mapBounds(page)).width).toBeGreaterThan(initialMap.width);
}

/** Põe o rato fora do centro do mapa, onde um zoom à volta do centro desviaria o ponto debaixo do cursor. */
async function moveMouseOverMap(page: Page) {
  const scrollerBounds = await visibleBounds(page, ".network-map__scroller");
  const cursor = {
    x: Math.round(scrollerBounds.x + scrollerBounds.width * 0.4),
    y: Math.round(scrollerBounds.y + scrollerBounds.height * 0.4),
  };
  await page.mouse.move(cursor.x, cursor.y);
  return cursor;
}

function mapBounds(page: Page) {
  return visibleBounds(page, ".network-map__svg");
}

async function visibleBounds(page: Page, selector: string) {
  const bounds = await page.locator(selector).boundingBox();
  if (!bounds) {
    throw new Error(`O elemento ${selector} não está visível.`);
  }
  return bounds;
}
