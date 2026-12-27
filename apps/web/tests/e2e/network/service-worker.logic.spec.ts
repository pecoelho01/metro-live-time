import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/test";

const RSC_QUERY_PARAM = "_rsc=";

function mainMenu(page: Page) {
  return page.getByRole("navigation", { name: "Menu principal" });
}

async function waitForServiceWorkerControl(page: Page) {
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
}

async function cachedUrls(page: Page) {
  return page.evaluate(async () => {
    const urls: string[] = [];
    for (const cacheName of await caches.keys()) {
      const cache = await caches.open(cacheName);
      urls.push(...(await cache.keys()).map((request) => request.url));
    }
    return urls;
  });
}

// O resto dos e2e bloqueia o service worker; aqui é preciso para confirmar o que ele interceta (#113).
test.use({ serviceWorkers: "allow" });

test.describe("service worker", () => {
  test("não serve nem guarda as respostas RSC das navegações", async ({ page }) => {
    await page.goto("/lisboa");
    await waitForServiceWorkerControl(page);

    const rscResponses: Array<{ url: string; fromServiceWorker: boolean }> = [];
    page.on("response", (response) => {
      if (response.url().includes(RSC_QUERY_PARAM)) {
        rscResponses.push({ url: response.url(), fromServiceWorker: response.fromServiceWorker() });
      }
    });
    // Ao recarregar, o prefetch do menu volta a ser pedido, agora com o service worker já a controlar a página.
    await page.reload();
    await expect.poll(() => rscResponses.length, "respostas RSC observadas").toBeGreaterThan(0);

    for (const label of ["Viagem", "Linhas", "Mapa"]) {
      await mainMenu(page).getByRole("link", { name: label, exact: true }).click();
      await expect(mainMenu(page).getByRole("link", { name: label, exact: true }))
        .toHaveAttribute("aria-current", "page");
    }

    expect(rscResponses.filter((response) => response.fromServiceWorker)).toEqual([]);

    const urls = await cachedUrls(page);
    expect(urls.some((url) => new URL(url).pathname.startsWith("/_next/static/"))).toBe(true);
    expect(urls.filter((url) => url.includes(RSC_QUERY_PARAM))).toEqual([]);
  });
});
