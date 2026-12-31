import type { Page, Route } from "@playwright/test";
import { EMPTY_WAITING_RESPONSE } from "../fixtures/api-mocks";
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
    { path: MARQUES_DE_POMBAL_PATH, apiRoute: "**/api/waiting/*", loadingElement: ".skeleton-block" },
    { path: "/lisboa/linhas", apiRoute: "**/api/status", loadingElement: ".status-card.loading" },
  ];

  function endlessAnimationNames(page: Page) {
    return page.evaluate(() => document.getAnimations()
      .filter((animation) => animation.effect?.getComputedTiming().endTime === Infinity)
      .map((animation) => (animation instanceof CSSAnimation ? animation.animationName : animation.id)));
  }

  for (const { path, apiRoute, loadingElement } of LOADING_PAGES) {
    test(`o carregamento não fica a animar quando se pede menos movimento (${path})`, async ({ page }) => {
      // Sem resposta, a página fica no estado de carregamento.
      await page.route(apiRoute, () => {});
      await page.goto(path);
      await expect(page.locator(loadingElement).first()).toBeVisible();
      // Sem a preferência há animações; confirma que o teste as deteta.
      expect(await endlessAnimationNames(page)).not.toEqual([]);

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
});
