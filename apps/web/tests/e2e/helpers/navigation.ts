import type { Page } from "@playwright/test";

// Viagem e Mapa eram as secções sem prefetch, onde o toque esperava pelo servidor (#110).
export const SLOW_START_TARGETS = [
  { label: "Viagem", segment: "viagem", heading: "Pesquisa a tua viagem" },
  { label: "Mapa", segment: "mapa", heading: "Mapa em tempo real" },
];
export const ROUTE_TREE_PREFETCH = "/_tree";

export function mainMenu(page: Page) {
  return page.getByRole("navigation", { name: "Menu principal" });
}

export function menuLink(page: Page, label: string) {
  return mainMenu(page).getByRole("link", { name: label, exact: true });
}

export function isRscRequestFor(url: string, path: string) {
  const { pathname, searchParams } = new URL(url);
  return pathname === path && searchParams.has("_rsc");
}

type HoldOptions = { letRouteTreeThrough: boolean; abortPagePrefetch?: boolean };

/**
 * Retém as respostas RSC de uma rota até `release()`, para simular um servidor lento sem depender de tempos.
 * Com `letRouteTreeThrough`, a árvore da rota passa logo: o router fica a conhecer o loading.tsx antes da página.
 * Com `abortPagePrefetch`, o prefetch dos dados da página falha e só o pedido da navegação fica retido.
 * Tem de ser chamado antes de `page.goto`, porque o prefetch começa quando a barra aparece.
 */
export async function holdRouteResponses(page: Page, path: string, { letRouteTreeThrough, abortPagePrefetch = false }: HoldOptions) {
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
