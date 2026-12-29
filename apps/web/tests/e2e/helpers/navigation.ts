import { expect, type Page } from "@playwright/test";

// Viagem e Mapa eram as secções sem prefetch, onde o toque esperava pelo servidor (#110).
export const SLOW_START_TARGETS = [
  { label: "Viagem", segment: "viagem", heading: "Planeia a viagem com a tua IA" },
  { label: "Mapa", segment: "mapa", heading: "Mapa em tempo real" },
];
export const ROUTE_TREE_PREFETCH = "/_tree";

export function mainMenu(page: Page) {
  return page.getByRole("navigation", { name: "Menu principal" });
}

export function menuLink(page: Page, label: string) {
  return mainMenu(page).getByRole("link", { name: label, exact: true });
}

export function menuIndicator(page: Page) {
  return mainMenu(page).locator(".main-menu__indicator");
}

async function centerOf(page: Page, label: string) {
  const box = await menuLink(page, label).boundingBox();
  if (!box) throw new Error(`O item "${label}" não está visível na barra.`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** A cápsula desliza, por isso a posição só conta quando chega ao item. */
export async function expectIndicatorOn(page: Page, label: string) {
  await expect(menuIndicator(page)).toHaveCSS("opacity", "1");
  const { x } = await centerOf(page, label);
  await expect.poll(async () => {
    const box = await menuIndicator(page).boundingBox();
    return box ? Math.abs(box.x + box.width / 2 - x) : Infinity;
  }, `cápsula em ${label}`).toBeLessThan(1);
}

/** Pressiona um item e desliza até outro (ou só `share` do caminho), sem largar. */
export async function slideMenu(page: Page, from: string, to: string, { share = 1 } = {}) {
  const start = await centerOf(page, from);
  const end = await centerOf(page, to);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + (end.x - start.x) * share, end.y, { steps: 10 });
}

/** O mesmo gesto com um toque real (CDP), que respeita `touch-action`. Só em Chromium. */
export async function touchSlideMenu(page: Page, from: string, to: string) {
  const start = await centerOf(page, from);
  const end = await centerOf(page, to);
  const session = await page.context().newCDPSession(page);
  const steps = 10;
  await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [start] });
  for (let step = 1; step <= steps; step += 1) {
    const x = start.x + ((end.x - start.x) * step) / steps;
    await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: start.y }] });
  }
  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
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
