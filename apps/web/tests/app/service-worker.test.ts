import { readFileSync } from "node:fs";
import vm from "node:vm";
import { describe, expect, it, vi } from "vitest";

interface ServiceWorkerResponse {
  ok: boolean;
  clone: () => unknown;
}

interface RequestStub {
  destination: string;
  headers: Headers;
  method: string;
  mode: string;
  url: string;
}

interface FetchEventStub {
  request: RequestStub;
  respondWith: (response: Promise<ServiceWorkerResponse>) => void;
  waitUntil: (work: Promise<unknown>) => void;
}

type FetchHandler = (event: FetchEventStub) => void;
type LifecycleHandler = (event: { waitUntil: (work: Promise<unknown>) => void }) => void;
type PushHandler = (event: {
  data?: { json: () => unknown };
  waitUntil: (work: Promise<unknown>) => void;
}) => void;
type NotificationClickHandler = (event: {
  notification: { close: () => void; data?: Record<string, unknown> };
  waitUntil: (work: Promise<unknown>) => void;
}) => void;
type CacheMatch = (
  request: RequestStub | string,
) => Promise<ServiceWorkerResponse | undefined>;

const serviceWorkerSource = readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8");
const ORIGIN = "https://metro-live-time.test";

describe("service worker", () => {
  it.each([
    { mode: "navigate", destination: "document", path: "/lisboa" },
    { mode: "no-cors", destination: "style", path: "/_next/static/css/app.css" },
  ])(
    "não bloqueia $destination enquanto escreve na cache",
    async ({ mode, destination, path }) => {
      const cacheWrite = createDeferredPromise();
      const networkResponse: ServiceWorkerResponse = {
        ok: true,
        clone: vi.fn(() => ({ body: "cached" })),
      };
      const { fetchHandler, cachePut } = loadServiceWorker({
        cacheWrite: cacheWrite.promise,
        networkResponse,
      });
      const responsePromises: Array<Promise<ServiceWorkerResponse>> = [];
      const lifetimePromises: Array<Promise<unknown>> = [];
      const request = createRequest({ destination, mode, path });

      fetchHandler({
        request,
        respondWith: (response) => responsePromises.push(response),
        waitUntil: (work) => lifetimePromises.push(work),
      });

      const response = await responsePromises[0];

      expect(response).toBe(networkResponse);
      expect(lifetimePromises).toHaveLength(1);
      await vi.waitFor(() => expect(cachePut).toHaveBeenCalledOnce());

      cacheWrite.resolve();
      await lifetimePromises[0];
    },
  );

  it.each([
    { name: "uma navegação RSC (_rsc na query)", request: createRequest({ path: "/lisboa/mapa?_rsc=abc12" }) },
    {
      name: "um prefetch RSC (header RSC)",
      request: createRequest({ path: "/lisboa/mapa", headers: { RSC: "1", "Next-Router-Prefetch": "1" } }),
    },
    {
      name: "um documento com _rsc na query",
      request: createRequest({ path: "/lisboa/mapa?_rsc=abc12", mode: "navigate", destination: "document" }),
    },
    { name: "um GET sem ficheiro imutável", request: createRequest({ path: "/lisboa/opengraph-image" }) },
    { name: "um pedido à API", request: createRequest({ path: "/api/status" }) },
    { name: "um POST", request: createRequest({ path: "/_next/static/chunks/app.js", method: "POST" }) },
    {
      name: "um ficheiro de outra origem",
      request: createRequest({ path: "/_next/static/chunks/app.js", origin: "https://cdn.example" }),
    },
  ])("não interceta $name", ({ request }) => {
    const { fetchHandler, cachePut, fetch } = loadServiceWorker({});
    const respondWith = vi.fn();
    const waitUntil = vi.fn();

    fetchHandler({ request, respondWith, waitUntil });

    expect(respondWith).not.toHaveBeenCalled();
    expect(waitUntil).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(cachePut).not.toHaveBeenCalled();
  });

  it.each([
    "/_next/static/chunks/app.js",
    "/assets/favicon.svg",
    "/manifest.webmanifest",
  ])("serve %s da cache sem ir à rede", async (path) => {
    const cachedResponse: ServiceWorkerResponse = { ok: true, clone: vi.fn() };
    const { fetchHandler, cachePut, fetch } = loadServiceWorker({ cacheMatch: async () => cachedResponse });
    const responsePromises: Array<Promise<ServiceWorkerResponse>> = [];
    const lifetimePromises: Array<Promise<unknown>> = [];

    fetchHandler({
      request: createRequest({ path, destination: "script", mode: "no-cors" }),
      respondWith: (response) => responsePromises.push(response),
      waitUntil: (work) => lifetimePromises.push(work),
    });

    await expect(responsePromises[0]).resolves.toBe(cachedResponse);
    await expect(lifetimePromises[0]).resolves.toBe(false);
    expect(fetch).not.toHaveBeenCalled();
    expect(cachePut).not.toHaveBeenCalled();
  });

  it("apaga as caches de versões anteriores ao ativar", async () => {
    const { activateHandler, cacheDelete } = loadServiceWorker({
      cacheNames: ["metro-live-time-next-v1", "metro-live-time-next-v2"],
    });
    const lifetimePromises: Array<Promise<unknown>> = [];

    activateHandler({ waitUntil: (work) => lifetimePromises.push(work) });
    await lifetimePromises[0];

    expect(cacheDelete).toHaveBeenCalledExactlyOnceWith("metro-live-time-next-v1");
  });

  it("guarda a página sem ligação ao instalar", async () => {
    const { installHandler, cacheAdd } = loadServiceWorker({});
    const lifetimePromises: Array<Promise<unknown>> = [];

    installHandler({ waitUntil: (work) => lifetimePromises.push(work) });
    await lifetimePromises[0];

    expect(cacheAdd).toHaveBeenCalledWith("/offline.html");
  });

  it("não serve a página sem ligação da cache antes de ir à rede", () => {
    const { fetchHandler } = loadServiceWorker({});
    const respondWith = vi.fn();

    fetchHandler({ request: createRequest({ path: "/offline.html" }), respondWith, waitUntil: vi.fn() });

    expect(respondWith).not.toHaveBeenCalled();
  });

  it("usa a navegação pedida em cache quando a rede falha", async () => {
    const request = createNavigationRequest("/lisboa/estacoes/alameda");
    const cachedResponse: ServiceWorkerResponse = { ok: true, clone: vi.fn() };
    const cacheMatch = vi.fn<CacheMatch>(async (cacheRequest) => {
      return cacheRequest === request ? cachedResponse : undefined;
    });
    const { fetchHandler, cachePut } = loadServiceWorker({
      cacheMatch,
      networkError: new Error("Rede indisponível"),
    });
    const responsePromises: Array<Promise<ServiceWorkerResponse>> = [];
    const lifetimePromises: Array<Promise<unknown>> = [];

    fetchHandler({
      request,
      respondWith: (response) => responsePromises.push(response),
      waitUntil: (work) => lifetimePromises.push(work),
    });

    await expect(responsePromises[0]).resolves.toBe(cachedResponse);
    await expect(lifetimePromises[0]).resolves.toBe(false);
    expect(cacheMatch).toHaveBeenCalledExactlyOnceWith(request);
    expect(cachePut).not.toHaveBeenCalled();
  });

  it.each([
    { name: "a página sem ligação", cachedPaths: ["/", "/offline.html"], servedPath: "/offline.html" },
    { name: "a raiz quando falta a página sem ligação", cachedPaths: ["/"], servedPath: "/" },
  ])("numa navegação fora da cache e sem rede, serve $name", async ({ cachedPaths, servedPath }) => {
    const request = createNavigationRequest("/lisboa/estacoes/alameda");
    const cachedResponses = new Map<RequestStub | string, ServiceWorkerResponse>(
      cachedPaths.map((path) => [path, { ok: true, clone: vi.fn() }]),
    );
    const { fetchHandler, cachePut } = loadServiceWorker({
      cacheMatch: async (cacheRequest) => cachedResponses.get(cacheRequest),
      networkError: new Error("Rede indisponível"),
    });
    const responsePromises: Array<Promise<ServiceWorkerResponse>> = [];
    const lifetimePromises: Array<Promise<unknown>> = [];

    fetchHandler({
      request,
      respondWith: (response) => responsePromises.push(response),
      waitUntil: (work) => lifetimePromises.push(work),
    });

    await expect(responsePromises[0]).resolves.toBe(cachedResponses.get(servedPath));
    await expect(lifetimePromises[0]).resolves.toBe(false);
    expect(cachePut).not.toHaveBeenCalled();
  });

  it("entrega a resposta de rede quando a escrita na cache falha", async () => {
    const cacheWrite = createDeferredPromise();
    const networkResponse: ServiceWorkerResponse = {
      ok: true,
      clone: vi.fn(() => ({ body: "cached" })),
    };
    const { fetchHandler, cachePut } = loadServiceWorker({
      cacheWrite: cacheWrite.promise,
      networkResponse,
    });
    const responsePromises: Array<Promise<ServiceWorkerResponse>> = [];
    const lifetimePromises: Array<Promise<unknown>> = [];

    fetchHandler({
      request: createNavigationRequest("/lisboa/linhas"),
      respondWith: (response) => responsePromises.push(response),
      waitUntil: (work) => lifetimePromises.push(work),
    });

    await expect(responsePromises[0]).resolves.toBe(networkResponse);
    await vi.waitFor(() => expect(cachePut).toHaveBeenCalledOnce());

    cacheWrite.reject(new Error("Cache indisponível"));
    await expect(lifetimePromises[0]).resolves.toBe(false);
  });

  it("não guarda respostas HTTP sem sucesso na cache", async () => {
    const networkResponse: ServiceWorkerResponse = { ok: false, clone: vi.fn() };
    const { fetchHandler, cachePut } = loadServiceWorker({ networkResponse });
    const responsePromises: Array<Promise<ServiceWorkerResponse>> = [];
    const lifetimePromises: Array<Promise<unknown>> = [];

    fetchHandler({
      request: createNavigationRequest("/lisboa/linhas"),
      respondWith: (response) => responsePromises.push(response),
      waitUntil: (work) => lifetimePromises.push(work),
    });

    await expect(responsePromises[0]).resolves.toBe(networkResponse);
    await expect(lifetimePromises[0]).resolves.toBe(false);
    expect(networkResponse.clone).not.toHaveBeenCalled();
    expect(cachePut).not.toHaveBeenCalled();
  });

  it("apresenta uma notificação para um payload push válido", async () => {
    const { pushHandler, showNotification } = loadServiceWorker({});
    const lifetimePromises: Array<Promise<unknown>> = [];

    pushHandler({
      data: { json: () => validPushPayload() },
      waitUntil: (work) => lifetimePromises.push(work),
    });
    await lifetimePromises[0];

    expect(showNotification).toHaveBeenCalledWith(
      "Problemas na Linha Azul",
      expect.objectContaining({
        body: "A Linha Azul está com problemas.",
        icon: "/assets/favicon.svg",
        tag: "metrolivetime:lisboa:Azul",
        data: expect.objectContaining({ network: "lisboa", line: "Azul", url: "/lisboa/linhas" }),
      }),
    );
  });

  it.each([
    undefined,
    { json: () => { throw new Error("invalid json"); } },
    { json: () => ({ ...validPushPayload(), line: "Roxa" }) },
    { json: () => ({ ...validPushPayload(), unexpected: true }) },
  ])("ignora payloads push inválidos", (data) => {
    const { pushHandler, showNotification } = loadServiceWorker({});
    const waitUntil = vi.fn();
    pushHandler({ data, waitUntil });

    expect(showNotification).not.toHaveBeenCalled();
    expect(waitUntil).not.toHaveBeenCalled();
  });

  it("navega o separador controlado e foca a página nova ao clicar", async () => {
    const focusPreviousPage = vi.fn();
    const focusTargetPage = vi.fn().mockResolvedValue(undefined);
    const navigate = vi.fn().mockResolvedValue({ focus: focusTargetPage });
    const { notificationClickHandler, matchAllClients, openWindow } = loadServiceWorker({
      windowClients: [{ focus: focusPreviousPage, navigate }],
    });
    const close = vi.fn();
    const lifetimePromises: Array<Promise<unknown>> = [];

    notificationClickHandler({
      notification: { close, data: { url: "/lisboa/linhas" } },
      waitUntil: (work) => lifetimePromises.push(work),
    });
    await lifetimePromises[0];

    expect(close).toHaveBeenCalledOnce();
    expect(matchAllClients).toHaveBeenCalledExactlyOnceWith({ type: "window" });
    expect(navigate).toHaveBeenCalledWith("https://metro-live-time.test/lisboa/linhas");
    expect(focusTargetPage).toHaveBeenCalledOnce();
    expect(focusPreviousPage).not.toHaveBeenCalled();
    expect(openWindow).not.toHaveBeenCalled();
  });

  it.each([
    {
      name: "é rejeitado",
      navigate: async () => {
        throw new TypeError("This service worker is not the client's active service worker.");
      },
    },
    { name: "não devolve a página nova", navigate: async () => null },
  ])("abre a página noutra janela, sem focar a antiga, quando navigate() $name", async ({ navigate }) => {
    const focus = vi.fn();
    const { notificationClickHandler, openWindow } = loadServiceWorker({ windowClients: [{ focus, navigate }] });
    const lifetimePromises: Array<Promise<unknown>> = [];

    notificationClickHandler({
      notification: { close: vi.fn(), data: { url: "/lisboa/linhas" } },
      waitUntil: (work) => lifetimePromises.push(work),
    });
    await lifetimePromises[0];

    expect(openWindow).toHaveBeenCalledExactlyOnceWith("https://metro-live-time.test/lisboa/linhas");
    expect(focus).not.toHaveBeenCalled();
  });

  it("abre uma janela quando não existe nenhuma", async () => {
    const { notificationClickHandler, openWindow } = loadServiceWorker({});
    const lifetimePromises: Array<Promise<unknown>> = [];

    notificationClickHandler({
      notification: { close: vi.fn(), data: { url: "/lisboa/linhas" } },
      waitUntil: (work) => lifetimePromises.push(work),
    });
    await lifetimePromises[0];

    expect(openWindow).toHaveBeenCalledWith("https://metro-live-time.test/lisboa/linhas");
  });

  it("não abre URLs externas fornecidas pela notificação", () => {
    const { notificationClickHandler, openWindow } = loadServiceWorker({});
    const waitUntil = vi.fn();

    notificationClickHandler({
      notification: { close: vi.fn(), data: { url: "https://attacker.example" } },
      waitUntil,
    });

    expect(waitUntil).not.toHaveBeenCalled();
    expect(openWindow).not.toHaveBeenCalled();
  });
});

function loadServiceWorker({
  cacheNames = [],
  cacheWrite,
  cacheMatch = async () => undefined,
  networkError,
  networkResponse,
  windowClients = [],
}: {
  cacheNames?: string[];
  cacheWrite?: Promise<void>;
  cacheMatch?: CacheMatch;
  networkError?: Error;
  networkResponse?: ServiceWorkerResponse;
  windowClients?: Array<{
    focus: () => Promise<unknown>;
    navigate: (url: string) => Promise<unknown>;
  }>;
}) {
  let installHandler: LifecycleHandler | undefined;
  let fetchHandler: FetchHandler | undefined;
  let activateHandler: LifecycleHandler | undefined;
  let pushHandler: PushHandler | undefined;
  let notificationClickHandler: NotificationClickHandler | undefined;
  const cachePut = vi.fn(() => cacheWrite ?? Promise.resolve());
  const showNotification = vi.fn().mockResolvedValue(undefined);
  const openWindow = vi.fn().mockResolvedValue(undefined);
  const matchAllClients = vi.fn().mockResolvedValue(windowClients);
  const cacheAdd = vi.fn(async () => undefined);
  const cache = { add: cacheAdd, put: cachePut };
  const cacheDelete = vi.fn(async () => true);
  const fetch = vi.fn(async () => {
      if (networkError) {
        throw networkError;
      }
      if (!networkResponse) {
        throw new Error("O teste não configurou uma resposta de rede.");
      }

      return networkResponse;
  });
  const context = vm.createContext({
    URL,
    caches: {
      delete: cacheDelete,
      keys: vi.fn(async () => cacheNames),
      match: cacheMatch,
      open: vi.fn(async () => cache),
    },
    fetch,
    self: {
      addEventListener: (eventName: string, handler: unknown) => {
        if (eventName === "fetch") {
          fetchHandler = handler as FetchHandler;
        } else if (eventName === "activate") {
          activateHandler = handler as LifecycleHandler;
        } else if (eventName === "install") {
          installHandler = handler as LifecycleHandler;
        } else if (eventName === "push") {
          pushHandler = handler as PushHandler;
        } else if (eventName === "notificationclick") {
          notificationClickHandler = handler as NotificationClickHandler;
        }
      },
      clients: { claim: vi.fn(), matchAll: matchAllClients, openWindow },
      location: { origin: ORIGIN },
      registration: { showNotification },
      skipWaiting: vi.fn(),
    },
  });

  vm.runInContext(serviceWorkerSource, context);

  if (!installHandler || !fetchHandler || !activateHandler) {
    throw new Error("O service worker não registou os handlers de install, fetch e activate.");
  }
  if (!pushHandler || !notificationClickHandler) {
    throw new Error("O service worker não registou os handlers de notificações.");
  }

  return {
    installHandler,
    cacheAdd,
    activateHandler,
    cacheDelete,
    fetch,
    fetchHandler,
    pushHandler,
    notificationClickHandler,
    cachePut,
    matchAllClients,
    openWindow,
    showNotification,
  };
}

function createNavigationRequest(path: string): RequestStub {
  return createRequest({ path, mode: "navigate", destination: "document" });
}

function createRequest({
  path,
  destination = "",
  headers = {},
  method = "GET",
  mode = "cors",
  origin = ORIGIN,
}: {
  path: string;
  destination?: string;
  headers?: Record<string, string>;
  method?: string;
  mode?: string;
  origin?: string;
}): RequestStub {
  return { destination, headers: new Headers(headers), method, mode, url: `${origin}${path}` };
}

function createDeferredPromise(): {
  promise: Promise<void>;
  resolve: () => void;
  reject: (error: Error) => void;
} {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((promiseResolve, promiseReject) => {
    resolve = promiseResolve;
    reject = promiseReject;
  });

  return { promise, resolve, reject };
}

function validPushPayload() {
  return {
    title: "Problemas na Linha Azul",
    body: "A Linha Azul está com problemas.",
    icon: "/assets/favicon.svg",
    network: "lisboa",
    line: "Azul",
    event: "problem_started",
    tag: "metrolivetime:lisboa:Azul",
    url: "/lisboa/linhas",
  };
}
