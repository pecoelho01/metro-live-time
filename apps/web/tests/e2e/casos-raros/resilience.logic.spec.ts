import type { Page, Route } from "@playwright/test";
import { EMPTY_WAITING_RESPONSE } from "../fixtures/api-mocks";
import { defaultFavoriteGroup, lisbonFavoriteGroups, seedLocalStorage } from "../fixtures/storage";
import { expect, test } from "../fixtures/test";
import { isRscRequestFor, menuLink } from "../helpers/navigation";

const MARQUES_DE_POMBAL_PATH = "/lisboa/estacoes/marques-de-pombal";
const TRINDADE_PATH = "/porto/estacoes/trindade";
const NO_TIMES_MESSAGE = "Sem tempos disponíveis para esta estação neste momento.";
const ESTIMATES_MESSAGE = "Sem dados em tempo real. A mostrar estimativas por horário/intervalo.";
// Janeiro em Lisboa (UTC+0). Às 00:50 ainda há partidas e às 02:30 já não, nas duas redes: em Lisboa pelo horário
// oficial (as últimas pouco depois da 01:30) e no Porto com saídas do terminal até à 01:05. Abrem às 06:30.
const BEFORE_LAST_TRAINS = new Date("2026-01-15T00:50:00Z");
const AFTER_LAST_TRAINS = new Date("2026-01-15T02:30:00Z");
const BEFORE_FIRST_TRAINS = new Date("2026-01-15T06:00:00Z");
const PROVOKED_ERROR = "falha provocada pelo teste";
const WAITING_REFRESH_MS = 10_000;
const OFFLINE_HEADING = "Sem ligação à internet";
const GENERIC_ERROR_HEADING = "Não foi possível abrir esta página";

function sourceBadges(page: Page) {
  return page.locator("article.direction .source-badge");
}

async function mockNoLiveTrains(page: Page) {
  await page.route("**/api/waiting/*", (route) => route.fulfill({ json: EMPTY_WAITING_RESPONSE }));
}

test.describe("fim do serviço", () => {
  test.beforeEach(async ({ page }) => {
    await mockNoLiveTrains(page);
  });

  test("uma atualização sem partidas não volta a mostrar a espera", async ({ page }) => {
    await page.clock.install({ time: AFTER_LAST_TRAINS });
    await page.goto(MARQUES_DE_POMBAL_PATH);
    const noTimes = page.getByText(NO_TIMES_MESSAGE);
    await expect(noTimes).toBeVisible();

    // O pedido seguinte fica sem resposta, para a atualização continuar em curso.
    await page.route("**/api/waiting/*", () => {});
    const refreshRequest = page.waitForRequest("**/api/waiting/*");
    await page.clock.runFor(WAITING_REFRESH_MS);
    await refreshRequest;

    await expect(page.getByRole("button", { name: "A atualizar" })).toBeVisible();
    await expect(noTimes).toBeVisible();
    await expect(page.locator(".departure-cards-skeleton")).toHaveCount(0);
  });

  for (const path of [MARQUES_DE_POMBAL_PATH, TRINDADE_PATH]) {
    test(`mostra os últimos comboios depois da meia-noite (${path})`, async ({ page }) => {
      await page.clock.setFixedTime(BEFORE_LAST_TRAINS);

      await page.goto(path);

      await expect(sourceBadges(page).first()).toHaveText("Estimado");
      await expect(page.locator("article.direction .time").first()).toHaveText(/^(\d+m )?\d+s$/);
    });

    test(`avisa que não há tempos depois dos últimos comboios (${path})`, async ({ page }) => {
      await page.clock.setFixedTime(AFTER_LAST_TRAINS);

      await page.goto(path);

      await expect(page.getByText(NO_TIMES_MESSAGE)).toBeVisible();
      await expect(page.locator("article.direction")).toHaveCount(0);
    });

    test(`volta a mostrar estimativas antes dos primeiros comboios (${path})`, async ({ page }) => {
      await page.clock.setFixedTime(BEFORE_FIRST_TRAINS);

      await page.goto(path);

      await expect(sourceBadges(page).first()).toHaveText("Estimado");
      await expect(page.getByText(NO_TIMES_MESSAGE)).toBeHidden();
    });
  }
});

test.describe("sem rede", () => {
  // O resto dos e2e bloqueia o service worker; aqui é ele que serve as páginas sem rede.
  test.use({ serviceWorkers: "allow" });

  /** O service worker guarda os ficheiros depois de responder; sem esta espera, a rede podia cair a meio. */
  async function waitForPageInCache(page: Page) {
    await page.waitForFunction(async () => {
      const files = Array.from(
        document.querySelectorAll<HTMLElement>('script[src^="/_next/static/"], link[rel="stylesheet"][href^="/_next/static/"]'),
        (element) => element.getAttribute("src") ?? element.getAttribute("href") ?? "",
      );
      const cachedResponses = await Promise.all([location.pathname, ...files].map((file) => caches.match(file)));
      return cachedResponses.every(Boolean);
    });
  }

  function abortAsOffline(route: Route) {
    return route.abort("internetdisconnected");
  }

  function offlineHeading(page: Page) {
    return page.getByRole("heading", { name: OFFLINE_HEADING, exact: true });
  }

  /** Abre a estação duas vezes: o service worker só guarda as páginas depois de controlar o separador. */
  async function openStationThenLoseNetwork(page: Page) {
    await page.goto(MARQUES_DE_POMBAL_PATH);
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    await page.reload();
    await expect(sourceBadges(page).first()).toHaveText("Tempo real");
    await waitForPageInCache(page);

    await page.context().setOffline(true);
    // `setOffline` não afeta os pedidos respondidos pelos mocks.
    await page.route("**/api/**", abortAsOffline);
  }

  async function restoreNetwork(page: Page) {
    await page.context().setOffline(false);
    await page.unroute("**/api/**", abortAsOffline);
  }

  /** Sem `goto`, que espera pela hidratação do React: a página sem ligação não o usa. */
  async function openUnvisitedPage(page: Page, path: string) {
    await page.evaluate((target) => { window.location.href = target; }, path);
    await page.waitForURL(`**${path}`);
  }

  test("uma estação já visitada abre com estimativas", async ({ page }) => {
    await openStationThenLoseNetwork(page);

    await page.reload();

    await expect(page.getByRole("heading", { name: "Marquês de Pombal" })).toBeVisible();
    await expect(page.getByText(ESTIMATES_MESSAGE)).toBeVisible();
    await expect(sourceBadges(page).first()).toHaveText("Estimado");
    await expect(offlineHeading(page)).toHaveCount(0);
  });

  test("uma página nunca visitada avisa que não há ligação à internet", async ({ page }) => {
    await openStationThenLoseNetwork(page);

    await openUnvisitedPage(page, "/lisboa/viagem");

    await expect(offlineHeading(page)).toBeVisible();
    await expect(page).toHaveURL(/\/lisboa\/viagem$/);
  });

  test("Tentar novamente abre a página pedida quando a ligação volta", async ({ page }) => {
    await openStationThenLoseNetwork(page);
    await openUnvisitedPage(page, "/lisboa/viagem");
    await expect(offlineHeading(page)).toBeVisible();

    await restoreNetwork(page);
    await page.getByRole("button", { name: "Tentar novamente" }).click();

    await expect(page.getByRole("heading", { name: "Planeia a viagem com a tua IA" })).toBeVisible();
    await expect(page).toHaveURL(/\/lisboa\/viagem$/);
    await expect(offlineHeading(page)).toHaveCount(0);
  });

  test("seguir o menu para uma página nunca visitada avisa que não há ligação", async ({ page }) => {
    // O router pré-carrega os links do menu e, conforme o momento em que a rede cai, a página podia abrir da
    // memória. Sem o prefetch, a Viagem fica de facto por carregar.
    await page.route((url) => isRscRequestFor(url.href, "/lisboa/viagem"), abortAsOffline);
    await openStationThenLoseNetwork(page);

    await menuLink(page, "Viagem").click();

    await expect(offlineHeading(page)).toBeVisible();
    await expect(page).toHaveURL(/\/lisboa\/viagem$/);
  });
});

test.describe("página de erro", () => {
  async function openAndListScripts(page: Page, path: string) {
    await page.goto(path);
    return page.locator("script[src]").evaluateAll((scripts) => scripts.map((script) => (script as HTMLScriptElement).src));
  }

  test("aparece quando a página falha e Tentar novamente recupera-a", async ({ page }) => {
    // O mapa formata a hora da última atualização enquanto desenha: um erro aí chega ao error.tsx.
    await page.addInitScript((message) => {
      const originalToLocaleTimeString = Date.prototype.toLocaleTimeString;
      Date.prototype.toLocaleTimeString = () => { throw new Error(message); };
      Object.assign(window, {
        e2eStopFailing: () => { Date.prototype.toLocaleTimeString = originalToLocaleTimeString; },
      });
    }, PROVOKED_ERROR);
    await page.goto("/lisboa/mapa");
    await expect(page.getByRole("heading", { name: GENERIC_ERROR_HEADING })).toBeVisible();

    await page.evaluate(() => (window as unknown as { e2eStopFailing: () => void }).e2eStopFailing());
    await page.getByRole("button", { name: "Tentar novamente" }).click();

    await expect(page.getByRole("region", { name: "Resumo operacional" })).toContainText("Atualizado às 12:00");
  });

  test("com ligação, Tentar novamente volta a pedir um ficheiro JavaScript que falhou", async ({ page }) => {
    const journeyScripts = await openAndListScripts(page, "/lisboa/viagem");
    const aboutScripts = await openAndListScripts(page, "/lisboa/sobre");
    const missingScripts = journeyScripts.filter((script) => !aboutScripts.includes(script));
    expect(missingScripts).not.toEqual([]);
    const isMissingScript = (url: URL) => missingScripts.includes(url.href);
    // Ao contrário de `setOffline`, falhar só estes pedidos mantém `navigator.onLine` a `true`.
    await page.route(isMissingScript, (route) => route.abort("connectionfailed"));
    // Descarta os ficheiros da Viagem que o prefetch do menu já tenha carregado.
    await page.reload();

    await menuLink(page, "Viagem").click();
    await expect(page.getByRole("heading", { name: GENERIC_ERROR_HEADING })).toBeVisible();
    await page.unroute(isMissingScript);
    await page.getByRole("button", { name: "Tentar novamente" }).click();

    await expect(page.getByRole("heading", { name: "Planeia a viagem com a tua IA" })).toBeVisible();
    await expect(page).toHaveURL(/\/lisboa\/viagem$/);
  });
});

test.describe("movimento reduzido", () => {
  const LOADING_PAGES = [
    {
      path: MARQUES_DE_POMBAL_PATH,
      apiRoute: "**/api/waiting/*",
      // O primeiro cartão cinzento está invisível, debaixo do comboio.
      loadingElement: ".departure-cards-skeleton > article .skeleton-block",
      animation: "waiting-pass-alternate",
    },
    {
      path: "/lisboa/estacoes/oriente",
      apiRoute: "**/api/waiting/*",
      loadingElement: ".waiting-track svg",
      animation: "waiting-pass",
    },
    { path: "/lisboa/linhas", apiRoute: "**/api/status", loadingElement: ".status-card.loading", animation: null },
  ];

  function endlessAnimationNames(page: Page) {
    return page.evaluate(() => document.getAnimations()
      .filter((animation) => animation.effect?.getComputedTiming().endTime === Infinity)
      .map((animation) => (animation instanceof CSSAnimation ? animation.animationName : animation.id)));
  }

  for (const { path, apiRoute, loadingElement, animation } of LOADING_PAGES) {
    test(`o carregamento não fica a animar quando se pede menos movimento (${path})`, async ({ page }) => {
      // Sem resposta, a página fica no estado de carregamento.
      await page.route(apiRoute, () => {});
      await page.goto(path);
      await expect(page.locator(loadingElement).first()).toBeVisible();
      // Sem a preferência há animações; confirma que o teste as deteta.
      const animations = await endlessAnimationNames(page);
      expect(animations).not.toEqual([]);
      if (animation) expect(animations).toContain(animation);

      await page.emulateMedia({ reducedMotion: "reduce" });

      await expect.poll(() => endlessAnimationNames(page)).toEqual([]);
    });
  }

  test("com menos movimento, uma mudança de layout aplica-se logo, sem transição", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/lisboa/mapa");

    // Mesmo quase instantânea, uma transição deixava medir o valor antigo, e o mapa ficava mal enquadrado.
    const paddingBottom = await page.locator(".shell").evaluate((shell: HTMLElement) => {
      const before = getComputedStyle(shell).paddingBottom;
      shell.style.paddingBottom = "200px";
      return { before, after: getComputedStyle(shell).paddingBottom };
    });

    expect(paddingBottom.before).not.toBe("200px");
    expect(paddingBottom.after).toBe("200px");
  });

  for (const { name, path, track } of [
    { name: "estação", path: MARQUES_DE_POMBAL_PATH, track: ".waiting-track" },
    { name: "favoritos", path: "/lisboa", track: ".waiting-mini-track" },
  ]) {
    test(`o comboio da espera fica parado e centrado (${name})`, async ({ page }) => {
      await seedLocalStorage(page, lisbonFavoriteGroups([defaultFavoriteGroup(["MP"])]));
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.route("**/api/waiting/*", () => {});
      await page.goto(path);

      // Aparece depois do atraso inicial, mesmo sem animações.
      await expect(page.locator(track)).toHaveCSS("opacity", "1");
      // Numa estação com duas linhas, a segunda não passa: só se vê um comboio.
      await expect(page.locator(`${track} svg`).filter({ visible: true })).toHaveCount(1);
      const trackBox = await page.locator(track).boundingBox();
      const trainBox = await page.locator(`${track} svg`).first().boundingBox();
      if (!trackBox || !trainBox) throw new Error("O carril e o comboio têm de estar visíveis.");
      expect(Math.abs(trainBox.x + trainBox.width / 2 - (trackBox.x + trackBox.width / 2))).toBeLessThanOrEqual(1);
      expect(await endlessAnimationNames(page)).toEqual([]);
    });
  }
});
