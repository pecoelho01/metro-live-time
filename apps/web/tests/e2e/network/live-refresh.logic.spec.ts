import type { Page } from "@playwright/test";
import { lisbonStatusWithInterruptions, mockApiFailure, mockInterruptedLines } from "../fixtures/api-mocks";
import marquesDePombalWaiting from "../fixtures/data/lisboa/waiting-marques-de-pombal.json";
import { defaultFavoriteGroup, lisbonFavoriteGroups, seedLocalStorage } from "../fixtures/storage";
import { expect, SERVICE_HOURS_INSTANT, test } from "../fixtures/test";
import { PLANNER_MAINTENANCE_REASON, planJourneyToOceanario } from "../helpers/journey";
import { holdRouteResponses, menuLink } from "../helpers/navigation";

const MARQUES_DE_POMBAL_PATH = "/lisboa/estacoes/marques-de-pombal";
const MARQUES_DE_POMBAL_WAITING_PATH = "/api/waiting/MP";
const FAVORITE_STATION_CODES = ["AM", "RA", "CS"];
const SCREENS = [
  { name: "mobile", viewport: { width: 390, height: 844 } },
  { name: "desktop", viewport: { width: 1280, height: 800 } },
];
const WAITING_REFRESH_MS = 10_000;
const STATUS_REFRESH_MS = 30_000;
const ONE_MINUTE_MS = 60_000;
// O primeiro comboio para Odivelas passa de 89 s ("1m 29s") para 209 s ("3m 29s").
const TRAIN_DELAY_SECONDS = 120;
const INITIAL_WAIT = "1m 29s";
const DELAYED_WAIT = "3m 29s";

function delayedArrival(seconds: string) {
  return String(Number(seconds) + TRAIN_DELAY_SECONDS);
}

async function respondWithWaitingTimes(page: Page, waitingTimes: typeof marquesDePombalWaiting) {
  await page.route("**/api/waiting/*", (route) => route.fulfill({ json: waitingTimes }));
}

async function delayTrains(page: Page) {
  const platforms = marquesDePombalWaiting.resposta.map((platform) => ({
    ...platform,
    tempoChegada1: delayedArrival(platform.tempoChegada1),
    tempoChegada2: delayedArrival(platform.tempoChegada2),
    tempoChegada3: delayedArrival(platform.tempoChegada3),
  }));
  await respondWithWaitingTimes(page, { ...marquesDePombalWaiting, resposta: platforms });
}

function odivelasDirection(page: Page) {
  return page.locator("article.direction").filter({ hasText: "Sentido - Odivelas" });
}

/** Guarda os caminhos dos pedidos de dados em tempo real feitos a partir deste momento. */
function trackLiveRequests(page: Page) {
  const livePaths: string[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (pathname === "/api/status" || pathname.startsWith("/api/waiting/")) livePaths.push(pathname);
  });
  return livePaths;
}

function onlyWaitingPaths(livePaths: string[]) {
  return livePaths.filter((path) => path.startsWith("/api/waiting/"));
}

/** O Playwright não consegue esconder um separador, por isso altera-se o valor que a aplicação lê. */
async function setTabHidden(page: Page, isHidden: boolean) {
  await page.evaluate((hidden) => {
    Object.defineProperty(document, "hidden", { configurable: true, value: hidden });
    document.dispatchEvent(new Event("visibilitychange"));
  }, isHidden);
}

test.describe("atualização automática", () => {
  test.beforeEach(async ({ page }) => {
    // Substitui a hora fixa por um relógio que avança com `runFor`, para não esperar 10 ou 30 segundos reais.
    await page.clock.install({ time: SERVICE_HOURS_INSTANT });
  });

  test("a estação mostra os novos tempos reais", async ({ page }) => {
    await page.goto(MARQUES_DE_POMBAL_PATH);
    const firstWait = odivelasDirection(page).locator(".time").first();
    await expect(firstWait).toHaveText(INITIAL_WAIT);

    await delayTrains(page);
    await page.clock.runFor(WAITING_REFRESH_MS);

    await expect(firstWait).toHaveText(DELAYED_WAIT);
  });

  test("a estação passa para estimativas quando a atualização falha e recupera a seguir", async ({ page }) => {
    await page.goto(MARQUES_DE_POMBAL_PATH);
    const sourceBadge = odivelasDirection(page).locator(".source-badge");
    await expect(sourceBadge).toHaveText("Tempo real");

    await mockApiFailure(page, "waiting");
    await page.clock.runFor(WAITING_REFRESH_MS);
    await expect(sourceBadge).toHaveText("Estimado");

    await respondWithWaitingTimes(page, marquesDePombalWaiting);
    await page.clock.runFor(WAITING_REFRESH_MS);
    await expect(sourceBadge).toHaveText("Tempo real");
  });

  test("os favoritos mostram os novos tempos reais", async ({ page }) => {
    await seedLocalStorage(page, lisbonFavoriteGroups([defaultFavoriteGroup(["MP"])]));
    await page.goto("/lisboa");
    const favoriteTimes = page.getByLabel("Tempos em tempo real");
    await expect(favoriteTimes).toContainText(INITIAL_WAIT);

    await delayTrains(page);
    await page.clock.runFor(WAITING_REFRESH_MS);

    await expect(favoriteTimes).toContainText(DELAYED_WAIT);
  });

  test("o mapa atualiza a hora dos dados", async ({ page }) => {
    await page.goto("/lisboa/mapa");
    const dashboard = page.getByRole("region", { name: "Resumo operacional" });
    await expect(dashboard).toContainText("Atualizado às 12:00");

    await page.clock.runFor(ONE_MINUTE_MS);

    await expect(dashboard).toContainText("Atualizado às 12:01");
  });

  test("a viagem deixa de mostrar tempo real quando a atualização falha", async ({ page }) => {
    test.skip(true, PLANNER_MAINTENANCE_REASON);
    await planJourneyToOceanario(page);
    const upcomingTrains = page.locator(".journey-upcoming-trains").first();
    await expect(upcomingTrains).toContainText("Tempo real");

    await mockApiFailure(page, "waiting");
    await page.clock.runFor(WAITING_REFRESH_MS);

    await expect(upcomingTrains).not.toContainText("Tempo real");
  });

  test("o estado das linhas mostra uma interrupção nova", async ({ page }) => {
    await page.goto("/lisboa/linhas");
    const greenLine = page.locator("article.status-card").filter({ hasText: "Linha Verde" });
    await expect(greenLine).toContainText("Operacional");

    await mockInterruptedLines(page, ["verde"]);
    await page.clock.runFor(STATUS_REFRESH_MS);

    await expect(greenLine).toContainText("Circulação interrompida");
  });

  test("a estação aberta mostra e retira o aviso de perturbação", async ({ page }) => {
    await page.goto(MARQUES_DE_POMBAL_PATH);
    await expect(odivelasDirection(page).locator(".time").first()).toHaveText(INITIAL_WAIT);
    const disruptionWarning = page.locator(".results .line-disruption-warning");
    await expect(disruptionWarning).toHaveCount(0);

    await mockInterruptedLines(page, ["amarela"]);
    await page.clock.runFor(STATUS_REFRESH_MS);
    await expect(disruptionWarning).toContainText("Linha Amarela");

    await mockInterruptedLines(page, []);
    await page.clock.runFor(STATUS_REFRESH_MS);
    await expect(disruptionWarning).toHaveCount(0);
  });

  test("não faz pedidos com o separador escondido e retoma quando volta a ficar visível", async ({ page }) => {
    await page.goto(MARQUES_DE_POMBAL_PATH);
    await expect(odivelasDirection(page).locator(".time").first()).toHaveText(INITIAL_WAIT);
    await setTabHidden(page, true);
    const liveRequests = trackLiveRequests(page);

    await page.clock.runFor(ONE_MINUTE_MS);
    expect(liveRequests).toEqual([]);

    await setTabHidden(page, false);
    await page.clock.runFor(STATUS_REFRESH_MS);
    await expect.poll(() => liveRequests).toEqual(expect.arrayContaining(["/api/waiting/MP", "/api/status"]));
  });

  for (const { name, viewport } of SCREENS) {
    test(`a página da estação só pede os tempos dessa estação (${name})`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await seedLocalStorage(page, lisbonFavoriteGroups([defaultFavoriteGroup(FAVORITE_STATION_CODES)]));
      const liveRequests = trackLiveRequests(page);
      await page.goto(MARQUES_DE_POMBAL_PATH);
      await expect(odivelasDirection(page).locator(".time").first()).toHaveText(INITIAL_WAIT);

      await page.clock.runFor(WAITING_REFRESH_MS);
      // Provar que um pedido não acontece exige esperar pela rede parada.
      await page.waitForLoadState("networkidle");

      const waitingRequests = onlyWaitingPaths(liveRequests);
      expect(new Set(waitingRequests)).toEqual(new Set([MARQUES_DE_POMBAL_WAITING_PATH]));
      expect(waitingRequests.length).toBeGreaterThan(1);
    });
  }

  test("voltar à página inicial pede logo os tempos dos favoritos", async ({ page }) => {
    await seedLocalStorage(page, lisbonFavoriteGroups([defaultFavoriteGroup(["MP"])]));
    await page.goto("/lisboa");
    await page.locator(".favorites-card").getByRole("button", { name: "Marquês de Pombal", exact: true }).click();
    await expect(page).toHaveURL(MARQUES_DE_POMBAL_PATH);
    await expect(odivelasDirection(page).locator(".time").first()).toHaveText(INITIAL_WAIT);

    await page.goBack();

    await expect(page.getByLabel("Tempos em tempo real")).toContainText(INITIAL_WAIT);
  });

  for (const path of ["/porto/estacoes/trindade", "/porto/linhas", "/porto/mapa"]) {
    test(`o Porto continua sem pedir tempo real com o passar do tempo (${path})`, async ({ page }) => {
      const liveRequests = trackLiveRequests(page);
      await page.goto(path);

      await page.clock.runFor(ONE_MINUTE_MS);
      // Provar que um pedido não acontece exige esperar pela rede parada.
      await page.waitForLoadState("networkidle");

      expect(liveRequests).toEqual([]);
    });
  }
});

test.describe("estado das linhas só onde é mostrado", () => {
  function greenLineCard(page: Page) {
    return page.locator("article.status-card").filter({ hasText: "Linha Verde" });
  }

  /** Retém as respostas do estado até `release()`; nessa altura, a linha verde já está interrompida. */
  async function holdInterruptedStatus(page: Page) {
    let release = () => {};
    const released = new Promise<void>((resolve) => { release = resolve; });
    await page.route("**/api/status", async (route) => {
      await released;
      await route.fulfill({ json: lisbonStatusWithInterruptions(["verde"]) });
    });
    return release;
  }

  test.beforeEach(async ({ page }) => {
    await page.clock.install({ time: SERVICE_HOURS_INSTANT });
  });

  for (const path of ["/lisboa/mapa", "/lisboa/viagem", "/lisboa/sobre", "/lisboa/definicoes"]) {
    test(`não pede o estado das linhas numa página que não o mostra (${path})`, async ({ page }) => {
      // Durante a manutenção, a página da viagem leva ao início, que mostra o estado.
      test.skip(path === "/lisboa/viagem", PLANNER_MAINTENANCE_REASON);
      const liveRequests = trackLiveRequests(page);
      await page.goto(path);

      await page.clock.runFor(ONE_MINUTE_MS);
      // Provar que um pedido não acontece exige esperar pela rede parada.
      await page.waitForLoadState("networkidle");

      expect(liveRequests).not.toContain("/api/status");
    });
  }

  test("não mostra um estado antigo ao voltar às linhas depois de mais de 30 segundos no mapa", async ({ page }) => {
    await page.goto("/lisboa/linhas");
    await expect(greenLineCard(page)).toContainText("Operacional");
    await menuLink(page, "Mapa").click();
    await expect(page.getByRole("region", { name: "Resumo operacional" })).toBeVisible();
    await page.clock.runFor(STATUS_REFRESH_MS + 1_000);

    const releaseStatus = await holdInterruptedStatus(page);
    await menuLink(page, "Linhas").click();

    await expect(greenLineCard(page)).toContainText("A consultar…");
    await expect(greenLineCard(page)).not.toContainText("Operacional");

    releaseStatus();
    await expect(greenLineCard(page)).toContainText("Circulação interrompida");
  });
});

test.describe("regresso à aplicação", () => {
  const LONG_ABSENCE_MS = 15_000;
  const SHORT_ABSENCE_MS = 4_000;
  // `pauseAt` só aceita um instante futuro.
  const PAUSE_MARGIN_MS = 1_000;
  const LIVE_PAGES = [
    { name: "a estação", path: MARQUES_DE_POMBAL_PATH, waitingPath: MARQUES_DE_POMBAL_WAITING_PATH },
    { name: "o mapa", path: "/lisboa/mapa", waitingPath: "/api/waiting/ALL" },
  ];

  /**
   * Para o relógio depois do primeiro pedido (a hidratação precisa dos temporizadores). A partir daí só avança com
   * `runFor`, por isso um pedido feito sem o avançar não pode vir do intervalo.
   */
  async function openAndPauseClock(page: Page, path: string, waitingPath: string) {
    await page.clock.install({ time: SERVICE_HOURS_INSTANT });
    const firstResponse = page.waitForResponse((response) => new URL(response.url()).pathname === waitingPath);
    await page.goto(path);
    await firstResponse;
    const currentTime = await page.evaluate(() => Date.now());
    await page.clock.pauseAt(currentTime + PAUSE_MARGIN_MS);
  }

  for (const { name, path, waitingPath } of LIVE_PAGES) {
    test(`${name} pede logo os tempos depois de uma ausência longa`, async ({ page }) => {
      await openAndPauseClock(page, path, waitingPath);
      await setTabHidden(page, true);
      const liveRequests = trackLiveRequests(page);
      await page.clock.runFor(LONG_ABSENCE_MS);
      expect(onlyWaitingPaths(liveRequests)).toEqual([]);

      await setTabHidden(page, false);

      await expect.poll(() => onlyWaitingPaths(liveRequests)).toEqual([waitingPath]);
    });

    test(`${name} não faz um pedido extra depois de uma ausência curta`, async ({ page }) => {
      await openAndPauseClock(page, path, waitingPath);
      await setTabHidden(page, true);
      const liveRequests = trackLiveRequests(page);
      await page.clock.runFor(SHORT_ABSENCE_MS);

      await setTabHidden(page, false);
      // Provar que um pedido não acontece exige esperar pela rede parada.
      await page.waitForLoadState("networkidle");

      expect(onlyWaitingPaths(liveRequests)).toEqual([]);
    });
  }

  test("a estação mostra os novos tempos sem esperar pelo intervalo", async ({ page }) => {
    await openAndPauseClock(page, MARQUES_DE_POMBAL_PATH, MARQUES_DE_POMBAL_WAITING_PATH);
    const firstWait = odivelasDirection(page).locator(".time").first();
    await expect(firstWait).toHaveText(INITIAL_WAIT);
    await setTabHidden(page, true);
    await page.clock.runFor(LONG_ABSENCE_MS);
    await delayTrains(page);

    await setTabHidden(page, false);

    await expect(firstWait).toHaveText(DELAYED_WAIT);
  });
});

test.describe("escolha de uma estação na página inicial", () => {
  const VISIBLE_TIME = "article.direction .time";

  async function chooseMarquesDePombal(page: Page) {
    await page.getByLabel("Escolher estação").selectOption({ label: "Marquês de Pombal" });
  }

  /** Conta as vezes em que os tempos já visíveis saem do ecrã, incluindo as que duram um só render. */
  async function countTimesDisappearing(page: Page) {
    await page.evaluate((selector) => {
      let wereVisible = document.querySelector(selector) !== null;
      document.body.dataset.timesDisappeared = "0";
      new MutationObserver(() => {
        const areVisible = document.querySelector(selector) !== null;
        if (wereVisible && !areVisible) {
          document.body.dataset.timesDisappeared = String(Number(document.body.dataset.timesDisappeared) + 1);
        }
        wereVisible = areVisible;
      }).observe(document.body, { childList: true, subtree: true });
    }, VISIBLE_TIME);
  }

  test("faz um só pedido e os tempos já mostrados não desaparecem ao abrir a página da estação", async ({ page }) => {
    const releaseStationPage = await holdRouteResponses(page, MARQUES_DE_POMBAL_PATH, { letRouteTreeThrough: false });
    await page.goto("/lisboa");
    const liveRequests = trackLiveRequests(page);
    await chooseMarquesDePombal(page);
    await expect(odivelasDirection(page).locator(".time").first()).toHaveText(INITIAL_WAIT);
    await countTimesDisappearing(page);

    releaseStationPage();
    await expect(page).toHaveURL(MARQUES_DE_POMBAL_PATH);
    // Provar que um pedido não acontece exige esperar pela rede parada.
    await page.waitForLoadState("networkidle");

    await expect(odivelasDirection(page).locator(".time").first()).toHaveText(INITIAL_WAIT);
    await expect(page.locator("body")).toHaveAttribute("data-times-disappeared", "0");
    expect(onlyWaitingPaths(liveRequests)).toEqual([MARQUES_DE_POMBAL_WAITING_PATH]);
  });

  test("a página da estação aproveita o pedido ainda em curso", async ({ page }) => {
    let respond = () => {};
    const responseReleased = new Promise<void>((resolve) => { respond = resolve; });
    await page.route("**/api/waiting/*", async (route) => {
      await responseReleased;
      await route.fulfill({ json: marquesDePombalWaiting });
    });
    await page.goto("/lisboa");
    const liveRequests = trackLiveRequests(page);

    await chooseMarquesDePombal(page);
    await expect(page).toHaveURL(MARQUES_DE_POMBAL_PATH);
    respond();

    await expect(odivelasDirection(page).locator(".time").first()).toHaveText(INITIAL_WAIT);
    // Provar que um pedido não acontece exige esperar pela rede parada.
    await page.waitForLoadState("networkidle");
    expect(onlyWaitingPaths(liveRequests)).toEqual([MARQUES_DE_POMBAL_WAITING_PATH]);
  });
});
