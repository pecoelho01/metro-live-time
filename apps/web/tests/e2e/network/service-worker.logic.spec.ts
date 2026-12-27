import type { BrowserContext, Page } from "@playwright/test";
import { expect, test } from "../fixtures/test";

const RSC_QUERY_PARAM = "_rsc=";
const LINES_PATH = "/lisboa/linhas";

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

/**
 * Simula o clique numa notificação de linha e devolve os endereços focados e abertos. O browser só autoriza `focus()` e
 * `openWindow()` num clique real, por isso são substituídos; `matchAll()` e `navigate()` são os do browser.
 */
async function clickLineNotification(context: BrowserContext) {
  const [serviceWorker] = context.serviceWorkers();

  return serviceWorker.evaluate(async (notificationUrl) => {
    interface WindowClientStub {
      id: string;
      url: string;
    }
    interface ServiceWorkerScope {
      clients: {
        get: (id: string) => Promise<WindowClientStub | undefined>;
        openWindow: (url: string) => Promise<null>;
      };
      WindowClient: { prototype: { focus: (this: WindowClientStub) => Promise<WindowClientStub> } };
    }

    const { clients, WindowClient } = globalThis as unknown as ServiceWorkerScope;
    const focusedUrls: string[] = [];
    const openedUrls: string[] = [];
    WindowClient.prototype.focus = async function focus() {
      // Depois de uma navegação, o cliente da página anterior já não existe e o browser não o consegue focar.
      if (!(await clients.get(this.id))) throw new TypeError("O cliente a focar já não existe.");
      focusedUrls.push(this.url);
      return this;
    };
    clients.openWindow = async (url) => {
      openedUrls.push(url);
      return null;
    };

    const pendingWork: Array<Promise<unknown>> = [];
    dispatchEvent(Object.assign(new Event("notificationclick"), {
      notification: { close: () => undefined, data: { url: notificationUrl } },
      waitUntil: (work: Promise<unknown>) => pendingWork.push(work),
    }));
    await Promise.all(pendingWork);

    return { focusedUrls, openedUrls };
  }, LINES_PATH);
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

  test("clicar numa notificação leva o separador controlado à página da linha", async ({ page, context }) => {
    await page.goto("/lisboa");
    await waitForServiceWorkerControl(page);

    const { focusedUrls, openedUrls } = await clickLineNotification(context);

    await expect(page).toHaveURL(LINES_PATH);
    expect(focusedUrls).toEqual([page.url()]);
    expect(openedUrls).toEqual([]);
  });

  test("clicar numa notificação abre a página da linha quando o separador não é controlado", async ({ page, context }) => {
    await page.goto("/lisboa");
    await waitForServiceWorkerControl(page);
    // Equivale a recarregar com Shift: a página deixa de ser controlada pelo service worker (#198).
    const devTools = await context.newCDPSession(page);
    const reloaded = page.waitForEvent("load");
    await devTools.send("Page.reload", { ignoreCache: true });
    await reloaded;
    expect(await page.evaluate(() => navigator.serviceWorker.controller)).toBeNull();

    const { focusedUrls, openedUrls } = await clickLineNotification(context);

    expect(openedUrls).toEqual([new URL(LINES_PATH, page.url()).href]);
    expect(focusedUrls).toEqual([]);
  });

  test("clicar numa notificação abre a página da linha sem nenhum separador aberto", async ({ page, context }) => {
    await page.goto("/lisboa");
    await waitForServiceWorkerControl(page);
    const linesUrl = new URL(LINES_PATH, page.url()).href;
    await page.close();

    const { focusedUrls, openedUrls } = await clickLineNotification(context);

    expect(openedUrls).toEqual([linesUrl]);
    expect(focusedUrls).toEqual([]);
  });
});
