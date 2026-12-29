import { expect, type Locator, type Page } from "@playwright/test";

const FIRST_YELLOW_TRAIN_NAME = "Amarela, sentido Odivelas";
const LISBON_STATION_COUNT = 50;

/** Comboios visíveis no mapa 3D. */
export function mapTrains(page: Page): Locator {
  return page.locator(".map-train:visible");
}

/** Comboios do diagrama, que substitui o mapa 3D quando este não está disponível. */
export function diagramTrains(page: Page): Locator {
  return page.locator(".network-map__svg .metro-map-train");
}

/** O mapa 3D só tem estações e comboios depois de o estilo carregar. */
export async function openMap3D(page: Page, path = "/lisboa/mapa") {
  await page.goto(path);
  await waitForMap3D(page);
}

export async function waitForMap3D(page: Page) {
  // Sem GPU, como no CI, desenhar o mapa pela primeira vez pode demorar mais do que o prazo normal.
  await expect(page.locator('.network-map__canvas[data-ready="true"]')).toBeVisible({ timeout: 15_000 });
}

/**
 * A aproximação dura 1,2 s; a câmara parou quando a referência deixa de saltar entre duas leituras. Ao seguir um
 * comboio, a referência tem de ser ele, porque são as estações que se deslocam no ecrã.
 */
export async function waitForCameraToStop(page: Page, tolerancePx = 6, reference = stationButton(page, "Marquês de Pombal")) {
  let previous: { x: number; y: number } | null = null;
  await expect.poll(async () => {
    const current = await elementCenter(reference);
    const movement = previous ? distance(current, previous) : Infinity;
    previous = current;
    return movement;
  }, { intervals: [500] }).toBeLessThan(tolerancePx);
}

export function distance(first: { x: number; y: number }, second: { x: number; y: number }) {
  return Math.hypot(first.x - second.x, first.y - second.y);
}

/** Num telemóvel não há botões de zoom no mapa 3D: o teclado faz o mesmo. */
export async function zoomIn3D(page: Page) {
  const zoomInButton = page.getByRole("button", { name: "Aumentar zoom" });
  if (await zoomInButton.isVisible()) {
    await zoomInButton.click();
    return;
  }
  await page.locator(".maplibregl-canvas").focus();
  await page.keyboard.press("+");
}

/** Estações cujo centro está fora do ecrã ou por baixo de um controlo, e que por isso não se podem tocar. */
export async function coveredStations(page: Page) {
  await expect(page.locator(".map-station")).toHaveCount(LISBON_STATION_COUNT);
  return page.locator(".map-station").evaluateAll((stations) => stations.filter((station) => {
    const bounds = station.getBoundingClientRect();
    const topElement = document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
    return !topElement?.closest(".map-marker");
  }).map((station) => station.getAttribute("aria-label")));
}

/** Terminais das quatro linhas: com todos à vista, a rede está toda no ecrã. */
const TERMINAL_STATION_NAMES = ["Odivelas", "Reboleira", "Aeroporto", "Cais do Sodré"];
// Abaixo desta fração do espaço livre, a rede fica demasiado pequena para se ler.
const MINIMUM_NETWORK_RATIO = 0.5;

/** A rede toda, legível, na área livre entre os filtros e o fundo do mapa (ou a barra de navegação). */
export async function expectWholeNetworkVisible(page: Page) {
  const viewport = page.viewportSize() ?? { width: 0, height: 0 };
  const filters = await page.locator(".network-map__filters").boundingBox();
  const menu = await page.getByRole("navigation", { name: "Menu principal" }).boundingBox();
  const top = filters ? filters.y + filters.height : 0;
  const bottom = menu && menu.y > viewport.height / 2 ? menu.y : viewport.height;

  // A meio da animação a rede passa por tamanhos maiores do que o final.
  await waitForCameraToStop(page, 0.5);
  const centers = await Promise.all(TERMINAL_STATION_NAMES.map((name) => elementCenter(stationButton(page, name))));
  for (const center of centers) {
    expect(center.x).toBeGreaterThan(0);
    expect(center.x).toBeLessThan(viewport.width);
    expect(center.y).toBeGreaterThan(top);
    expect(center.y).toBeLessThan(bottom);
  }
  // A dimensão que limita o enquadramento tem de ser aproveitada.
  const filledRatio = Math.max(span(centers.map((center) => center.x)) / viewport.width,
    span(centers.map((center) => center.y)) / (bottom - top));
  expect(filledRatio).toBeGreaterThan(MINIMUM_NETWORK_RATIO);
}

/**
 * Conta os píxeis do canvas WebGL com a cor exata de uma linha (`--blue`, `--yellow`, ...), para provar o que
 * está de facto desenhado. O resto da página é escondido na captura.
 */
export async function countMapPixels(page: Page, colorToken: string) {
  const screenshot = await page.screenshot({
    style: "body * { visibility: hidden !important; } .maplibregl-canvas { visibility: visible !important; }",
  });

  return page.evaluate(async ({ source, token }) => {
    const image = new Image();
    image.src = source;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d", { willReadFrequently: true })!;
    context.fillStyle = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
    context.fillRect(0, 0, 1, 1);
    const [red, green, blue] = context.getImageData(0, 0, 1, 1).data;
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    const tolerance = 8;
    let count = 0;
    for (let index = 0; index < pixels.length; index += 4) {
      if (Math.abs(pixels[index] - red) <= tolerance && Math.abs(pixels[index + 1] - green) <= tolerance
        && Math.abs(pixels[index + 2] - blue) <= tolerance) {
        count += 1;
      }
    }
    return count;
  }, { source: `data:image/png;base64,${screenshot.toString("base64")}`, token: colorToken });
}

function span(values: number[]) {
  return Math.max(...values) - Math.min(...values);
}

/** Sem WebGL, como num browser ou dispositivo que não o suporta. */
export async function disableWebGL(page: Page) {
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    Object.defineProperty(HTMLCanvasElement.prototype, "getContext", {
      value(this: HTMLCanvasElement, contextId: string, options?: unknown) {
        return contextId.startsWith("webgl") ? null : Reflect.apply(getContext, this, [contextId, options]);
      },
    });
  });
}

/** Atrasa as respostas dos workers, como num dispositivo com pouco CPU. */
export async function delayWorkerMessages(page: Page, delayMs: number) {
  await page.addInitScript((delay) => {
    const addEventListener = Worker.prototype.addEventListener;
    Object.defineProperty(Worker.prototype, "addEventListener", {
      value(this: Worker, type: string, listener: EventListener, options?: AddEventListenerOptions) {
        const delayedListener = (event: Event) => window.setTimeout(() => listener.call(this, event), delay);
        Reflect.apply(addEventListener, this, [type, type === "message" ? delayedListener : listener, options]);
      },
    });
  }, delayMs);
}

export async function openDiagram(page: Page, path = "/lisboa/mapa") {
  await disableWebGL(page);
  await page.goto(path);
  await expect(page.locator(".network-map__svg")).toBeVisible();
}

export async function elementCenter(locator: Locator) {
  const bounds = await locator.boundingBox();
  if (!bounds) throw new Error("O elemento não está visível.");
  return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
}

export function trainDetails(page: Page): Locator {
  return page.getByRole("complementary", { name: "Detalhes do metro" });
}

export function stationDetails(page: Page, stationName: string): Locator {
  return page.getByRole("complementary", { name: `Estação ${stationName}` });
}

export function stationButton(page: Page, stationName: string): Locator {
  return page.getByRole("button", { name: `Estação ${stationName}`, exact: true });
}

/** No diagrama, o centro do grupo da estação inclui o nome; o clique tem de cair no círculo da estação. */
export function diagramStationHitArea(page: Page, stationName: string): Locator {
  return stationButton(page, stationName).locator(".map-hitbox");
}

/**
 * Os comboios seguintes do mesmo sentido ficam parados no terminal, uns por cima dos outros, por isso o clique
 * vai para o último desenhado, que é o que fica por cima. No mapa 3D visto de longe, esses comboios estão por
 * baixo da estação: o clique só os abre no diagrama ou com o mapa aproximado.
 */
export async function clickYellowTrain(page: Page) {
  await page.getByRole("button", { name: FIRST_YELLOW_TRAIN_NAME }).last().click();
}

export async function openTrainDetailsWithKeyboard(page: Page) {
  await page.getByRole("button", { name: FIRST_YELLOW_TRAIN_NAME }).first().focus();
  await page.keyboard.press("Enter");
}

/** Um toque a sério num ponto do ecrã, com o dedo quando o dispositivo o permite. */
export async function tapAt(page: Page, point: { x: number; y: number }, hasTouch: boolean) {
  if (hasTouch) {
    await page.touchscreen.tap(point.x, point.y);
    return;
  }
  await page.mouse.click(point.x, point.y);
}

/**
 * O `wheelDelta` do Playwright depende do motor: ±120 no Chromium, como a roda de um rato, e três vezes a deslocação
 * no WebKit, como um trackpad. Estes helpers fixam-no. Os eventos continuam a ser reais e a deslocar a página.
 */
export async function emulateTrackpadWheelDelta(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(WheelEvent.prototype, "wheelDelta", {
      get(this: WheelEvent) {
        return this.deltaY * -3;
      },
    });
  });
}

export async function emulateMouseWheelDelta(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(WheelEvent.prototype, "wheelDelta", {
      get(this: WheelEvent) {
        return Math.sign(this.deltaY) * -120;
      },
    });
  });
}

/** Regista, para cada evento da roda, se a aplicação impediu a deslocação do browser. */
export async function recordWheelPrevention(page: Page) {
  const preventedEvents = await page.evaluateHandle(() => {
    const recordedEvents: boolean[] = [];
    window.addEventListener("wheel", (event) => recordedEvents.push(event.defaultPrevented), { passive: true });
    return recordedEvents;
  });
  return () => preventedEvents.jsonValue();
}

export function mapScrollPosition(page: Page) {
  return page.locator(".network-map__scroller")
    .evaluate((scroller) => ({ left: scroller.scrollLeft, top: scroller.scrollTop }));
}
