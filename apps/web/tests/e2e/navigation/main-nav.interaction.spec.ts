import type { Locator, Page, Response } from "@playwright/test";
import { expect, test } from "../fixtures/test";

const NAVIGATION_TARGETS = [
  { label: "Viagem", path: "/lisboa/viagem", heading: "Pesquisa a tua viagem" },
  { label: "Linhas", path: "/lisboa/linhas", heading: "Linhas" },
  { label: "Mapa", path: "/lisboa/mapa", heading: "Mapa em tempo real" },
  { label: "Sobre", path: "/lisboa/sobre", heading: "Criador do site" },
  { label: "Início", path: "/lisboa", heading: "Próximos metros" },
];

// Viagem e Mapa eram as secções sem prefetch, onde o toque esperava pelo servidor (#110).
const SLOW_START_TARGETS = [
  { label: "Viagem", segment: "viagem", heading: "Pesquisa a tua viagem" },
  { label: "Mapa", segment: "mapa", heading: "Mapa em tempo real" },
];
const PREFETCHED_SEGMENTS = ["viagem", "linhas", "mapa", "sobre"];
const ROUTE_TREE_PREFETCH = "/_tree";

function mainMenu(page: Page) {
  return page.getByRole("navigation", { name: "Menu principal" });
}

function menuLink(page: Page, label: string) {
  return mainMenu(page).getByRole("link", { name: label, exact: true });
}

function backgroundOf(link: Locator) {
  return link.evaluate((element) => getComputedStyle(element).backgroundColor);
}

function isRscRequestFor(url: string, path: string) {
  const { pathname, searchParams } = new URL(url);
  return pathname === path && searchParams.has("_rsc");
}

function isRouteTreeResponseFor(response: Response, path: string) {
  const isRouteTree = response.request().headers()["next-router-segment-prefetch"] === ROUTE_TREE_PREFETCH;
  return isRouteTree && isRscRequestFor(response.url(), path);
}

type HoldOptions = { letRouteTreeThrough: boolean; abortPagePrefetch?: boolean };

/**
 * Retém as respostas RSC de uma rota até `release()`, para simular um servidor lento sem depender de tempos.
 * Com `letRouteTreeThrough`, a árvore da rota passa logo: o router fica a conhecer o loading.tsx antes da página.
 * Com `abortPagePrefetch`, o prefetch dos dados da página falha e só o pedido da navegação fica retido.
 * Tem de ser chamado antes de `page.goto`, porque o prefetch começa quando a barra aparece.
 */
async function holdRouteResponses(page: Page, path: string, { letRouteTreeThrough, abortPagePrefetch = false }: HoldOptions) {
  let release = () => {};
  const released = new Promise<void>((resolve) => { release = resolve; });

  await page.route((url) => isRscRequestFor(url.href, path), async (route) => {
    const headers = route.request().headers();
    const isRouteTree = headers["next-router-segment-prefetch"] === ROUTE_TREE_PREFETCH;
    if (letRouteTreeThrough && isRouteTree) return route.continue();
    if (abortPagePrefetch && headers["next-router-prefetch"]) return route.abort();
    await released;
    await route.continue();
  });

  return release;
}

test.describe("navegação principal", () => {
  test("percorre todas as secções e marca a página atual", async ({ page }) => {
    await page.goto("/lisboa");

    for (const target of NAVIGATION_TARGETS) {
      await mainMenu(page).getByRole("link", { name: target.label, exact: true }).click();

      await expect(page).toHaveURL(new RegExp(`${target.path}$`));
      await expect(page.getByRole("heading", { name: target.heading, exact: true })).toBeVisible();
      await expect(mainMenu(page).getByRole("link", { name: target.label, exact: true }))
        .toHaveAttribute("aria-current", "page");
    }
  });

  for (const target of SLOW_START_TARGETS) {
    test(`destaca ${target.label} logo no toque, antes de o servidor responder`, async ({ page }) => {
      const releaseResponses = await holdRouteResponses(page, `/lisboa/${target.segment}`, { letRouteTreeThrough: false });
      // Com respostas retidas a rede nunca fica parada, por isso não se espera por "networkidle".
      await page.goto("/lisboa", { waitUntil: "load" });
      const activeBackground = await backgroundOf(menuLink(page, "Início"));
      const inactiveBackground = await backgroundOf(menuLink(page, "Sobre"));

      await menuLink(page, target.label).click();

      // O pathname ainda não mudou, mas só o item tocado tem o aspeto de ativo.
      await expect(page).toHaveURL(/\/lisboa$/);
      await expect(menuLink(page, target.label)).toHaveCSS("background-color", activeBackground);
      await expect(menuLink(page, "Início")).toHaveCSS("background-color", inactiveBackground);
      await expect(menuLink(page, "Início")).toHaveAttribute("aria-current", "page");

      releaseResponses();
      await expect(page.getByRole("heading", { name: target.heading, exact: true })).toBeVisible();
      await expect(menuLink(page, target.label)).toHaveAttribute("aria-current", "page");
    });

    test(`mostra logo o ecrã de espera quando ${target.label} ainda não chegou`, async ({ page }) => {
      const path = `/lisboa/${target.segment}`;
      // Desde o Next 16.5, um toque durante o prefetch da página espera por esse prefetch em vez de mostrar o
      // loading.tsx. Por isso o prefetch da página falha e é o pedido da própria navegação que fica retido.
      const releaseResponses = await holdRouteResponses(page, path, { letRouteTreeThrough: true, abortPagePrefetch: true });
      const routeTreeLoaded = page.waitForResponse((response) => isRouteTreeResponseFor(response, path));
      const pagePrefetchFailed = page.waitForEvent("requestfailed", (request) => isRscRequestFor(request.url(), path));
      await page.goto("/lisboa", { waitUntil: "load" });
      await Promise.all([routeTreeLoaded, pagePrefetchFailed]);

      await menuLink(page, target.label).click();

      await expect(page).toHaveURL(new RegExp(`${path}$`));
      await expect(page.getByRole("status").filter({ hasText: "O metro está a chegar" })).toBeVisible();

      releaseResponses();
      await expect(page.getByRole("heading", { name: target.heading, exact: true })).toBeVisible();
    });
  }

  for (const network of ["lisboa", "porto"]) {
    test(`faz prefetch de todas as secções ao abrir a página (${network})`, async ({ page }) => {
      const prefetchedPaths = new Set<string>();
      page.on("request", (request) => {
        if (request.headers()["next-router-prefetch"]) prefetchedPaths.add(new URL(request.url()).pathname);
      });

      await page.goto(`/${network}`);

      for (const segment of PREFETCHED_SEGMENTS) {
        await expect.poll(() => prefetchedPaths.has(`/${network}/${segment}`), `prefetch de /${segment}`).toBe(true);
      }
    });
  }

  test("o Início fica marcado na página de uma estação", async ({ page }) => {
    await page.goto("/lisboa/estacoes/marques-de-pombal");

    await expect(mainMenu(page).getByRole("link", { name: "Início", exact: true }))
      .toHaveAttribute("aria-current", "page");
  });

  test("o viewport cobre o ecrã para a barra respeitar as safe areas do iOS", async ({ page }) => {
    // Sem viewport-fit=cover, o iOS devolve 0 em env(safe-area-inset-*) e a barra fica sob o indicador home.
    await page.goto("/lisboa");

    await expect(page.locator('meta[name="viewport"]')).toHaveAttribute("content", /viewport-fit=cover/);
  });

  test("muda de rede através da ligação do cabeçalho", async ({ page }) => {
    await page.goto("/lisboa/linhas");

    await page.getByRole("link", { name: "Mudar de metro (atual: Lisboa)" }).filter({ visible: true }).click();

    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("heading", { name: "Qual rede?" })).toBeVisible();
  });

  test("alterna o tema e mantém-no depois de recarregar", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/lisboa");

    await page.getByRole("button", { name: "Ativar modo escuro" }).filter({ visible: true }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(page.getByRole("button", { name: "Ativar modo claro" }).filter({ visible: true })).toBeVisible();
  });
});
