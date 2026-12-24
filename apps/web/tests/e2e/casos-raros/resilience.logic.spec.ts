import type { Page } from "@playwright/test";
import { EMPTY_WAITING_RESPONSE } from "../fixtures/api-mocks";
import { expect, test } from "../fixtures/test";

const MARQUES_DE_POMBAL_PATH = "/lisboa/estacoes/marques-de-pombal";
const TRINDADE_PATH = "/porto/estacoes/trindade";
const NO_TIMES_MESSAGE = "Sem tempos disponíveis para esta estação neste momento.";
const ESTIMATES_MESSAGE = "Sem dados em tempo real. A mostrar estimativas por horário/intervalo.";
// Janeiro em Lisboa (UTC+0). As últimas partidas estimadas saem do terminal à 01:05 e as primeiras às 06:30.
const BEFORE_LAST_TRAINS = new Date("2026-01-15T00:50:00Z");
const AFTER_LAST_TRAINS = new Date("2026-01-15T02:30:00Z");
const BEFORE_FIRST_TRAINS = new Date("2026-01-15T06:00:00Z");
const PROVOKED_ERROR = "falha provocada pelo teste";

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

  /** Abre a estação duas vezes: o service worker só guarda as páginas depois de controlar o separador. */
  async function openStationThenLoseNetwork(page: Page) {
    await page.goto(MARQUES_DE_POMBAL_PATH);
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    await page.reload();
    await expect(sourceBadges(page).first()).toHaveText("Tempo real");
    await waitForPageInCache(page);

    await page.context().setOffline(true);
    // `setOffline` não afeta os pedidos respondidos pelos mocks.
    await page.route("**/api/**", (route) => route.abort("internetdisconnected"));
  }

  test("uma estação já visitada abre com estimativas", async ({ page }) => {
    await openStationThenLoseNetwork(page);

    await page.reload();

    await expect(page.getByRole("heading", { name: "Marquês de Pombal" })).toBeVisible();
    await expect(page.getByText(ESTIMATES_MESSAGE)).toBeVisible();
    await expect(sourceBadges(page).first()).toHaveText("Estimado");
  });

  test.describe("página nunca visitada", () => {
    // Faz parte do bug abaixo: a página inicial vem da cache, mas o JavaScript dela pode não estar lá.
    test.use({ allowedPageError: /Failed to load chunk/ });

    test("avisa que não há ligação à internet", async ({ page }) => {
      await openStationThenLoseNetwork(page);

      // Sem `goto`, que espera pela hidratação: com o bug, a página pode nunca ficar interativa.
      await page.evaluate((path) => { window.location.href = path; }, "/lisboa/viagem");
      await page.waitForURL("**/lisboa/viagem");

      // Bug: mostra "Qual rede?" ou a página de erro, sem dizer que falta a ligação. Issue #148.
      test.fail();
      await expect(page.getByText(/sem (rede|ligação|internet)|offline/i).first()).toBeVisible();
    });
  });
});

test.describe("página de erro", () => {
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
    await expect(page.getByRole("heading", { name: "Não foi possível abrir esta página" })).toBeVisible();

    await page.evaluate(() => (window as unknown as { e2eStopFailing: () => void }).e2eStopFailing());
    await page.getByRole("button", { name: "Tentar novamente" }).click();

    await expect(page.getByRole("region", { name: "Resumo operacional" })).toContainText("Atualizado às 12:00");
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
});
