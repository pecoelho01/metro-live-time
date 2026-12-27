// Mudar o nome quando a estratégia de cache muda, para o `activate` apagar as entradas antigas.
const CACHE_NAME = "metro-live-time-next-v2";
// O browser só reinstala o service worker quando `sw.js` muda, por isso só então é renovado o conteúdo de
// `offline.html` guardado na cache.
const OFFLINE_PAGE = "/offline.html";
const APP_SHELL = [
  "/",
  OFFLINE_PAGE,
  "/assets/favicon.svg",
  "/manifest.webmanifest",
];
// Só estes ficheiros são servidos da cache primeiro: os de `/_next/static/` têm um hash no nome e os de
// `/assets/` não mudam entre builds. O resto (respostas RSC, imagens geradas, etc.) vai sempre à rede.
const IMMUTABLE_ASSET_PREFIXES = ["/_next/static/", "/assets/"];
const APP_SHELL_ASSETS = new Set(APP_SHELL.filter((path) => path !== "/" && path !== OFFLINE_PAGE));
const NOTIFICATION_ICON = "/assets/favicon.svg";
const NOTIFICATION_LINES = new Set(["Azul", "Amarela", "Verde", "Vermelha"]);

self.addEventListener("install", (event) => {
  event.waitUntil(cacheAppShell());
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(deleteOldCaches());
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  const requestIsCacheable = (
    request.method === "GET"
    && url.origin === self.location.origin
    && !url.pathname.startsWith("/api/")
    && !isRscRequest(request, url)
  );

  if (!requestIsCacheable) {
    return;
  }

  const requestIsNavigation = (
    request.mode === "navigate"
    || request.destination === "document"
  );
  if (requestIsNavigation) {
    respondToNavigation(event);
    return;
  }

  if (isCacheFirstAsset(url)) {
    respondToAsset(event);
  }
});

self.addEventListener("push", (event) => {
  const payload = parsePushPayload(event.data);
  if (!payload) {
    return;
  }

  event.waitUntil(self.registration.showNotification(payload.title, {
    body: payload.body,
    icon: NOTIFICATION_ICON,
    tag: notificationTag(payload.network, payload.line),
    data: {
      url: payload.url,
      network: payload.network,
      line: payload.line,
      event: payload.event,
    },
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = safeNotificationUrl(event.notification.data?.url);
  if (!targetUrl) {
    return;
  }

  event.waitUntil(openNotificationTarget(targetUrl));
});

/**
 * As respostas RSC do Next dependem do build: servir uma de um build anterior obriga o Next a recarregar a página.
 */
function isRscRequest(request, url) {
  return url.searchParams.has("_rsc") || request.headers.get("RSC") === "1";
}

function isCacheFirstAsset(url) {
  return (
    IMMUTABLE_ASSET_PREFIXES.some((prefix) => url.pathname.startsWith(prefix))
    || APP_SHELL_ASSETS.has(url.pathname)
  );
}

async function cacheAppShell() {
  const cache = await caches.open(CACHE_NAME);
  await Promise.allSettled(
    APP_SHELL.map((path) => cache.add(path)),
  );
}

async function deleteOldCaches() {
  const cacheNames = await caches.keys();
  const oldCacheNames = cacheNames.filter(
    (cacheName) => cacheName !== CACHE_NAME,
  );

  await Promise.all(
    oldCacheNames.map((cacheName) => caches.delete(cacheName)),
  );
}

function respondToNavigation(event) {
  const { request } = event;
  const networkResponse = fetch(request).then(prepareNetworkResponse);

  event.respondWith(
    networkResponse
      .then(({ response }) => response)
      .catch(() => findOfflineResponse(request)),
  );
  event.waitUntil(storePreparedResponse(request, networkResponse));
}

async function findOfflineResponse(request) {
  return (
    await caches.match(request)
    || await caches.match(OFFLINE_PAGE)
    || caches.match("/")
  );
}

function respondToAsset(event) {
  const { request } = event;
  const assetResponse = findAssetResponse(request);

  event.respondWith(assetResponse.then(({ response }) => response));
  event.waitUntil(storePreparedResponse(request, assetResponse));
}

async function findAssetResponse(request) {
  const cachedResponse = await caches.match(request);
  if (cachedResponse) {
    return { response: cachedResponse, cacheResponse: null };
  }

  return prepareNetworkResponse(await fetch(request));
}

function prepareNetworkResponse(response) {
  return {
    response,
    cacheResponse: response.ok ? response.clone() : null,
  };
}

async function storePreparedResponse(request, responsePromise) {
  try {
    const { cacheResponse } = await responsePromise;
    if (!cacheResponse) {
      return false;
    }

    const cache = await caches.open(CACHE_NAME);
    await cache.put(request, cacheResponse);
    return true;
  } catch {
    // A cache é uma otimização; a resposta de rede deve continuar disponível.
    return false;
  }
}

function parsePushPayload(pushData) {
  if (!pushData) return null;

  let payload;
  try {
    payload = pushData.json();
  } catch {
    return null;
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return null;
  }

  const expectedKeys = ["title", "body", "icon", "network", "line", "event", "tag", "url"];
  if (Object.keys(payload).some((key) => !expectedKeys.includes(key))) {
    return null;
  }

  const expectedTag = notificationTag(payload.network, payload.line);
  const expectedUrl = payload.network === "lisboa" ? "/lisboa/linhas" : "";
  if (
    typeof payload.title !== "string"
    || !payload.title.trim()
    || payload.title.length > 120
    || typeof payload.body !== "string"
    || !payload.body.trim()
    || payload.body.length > 400
    || payload.icon !== NOTIFICATION_ICON
    || payload.network !== "lisboa"
    || !NOTIFICATION_LINES.has(payload.line)
    || !["problem_started", "problem_resolved"].includes(payload.event)
    || payload.tag !== expectedTag
    || payload.url !== expectedUrl
  ) {
    return null;
  }

  return payload;
}

function notificationTag(network, line) {
  return `metrolivetime:${network}:${line}`;
}

function safeNotificationUrl(candidateUrl) {
  if (typeof candidateUrl !== "string") return null;

  let targetUrl;
  try {
    targetUrl = new URL(candidateUrl, self.location.origin);
  } catch {
    return null;
  }
  if (
    targetUrl.origin !== self.location.origin
    || targetUrl.pathname !== "/lisboa/linhas"
    || targetUrl.search
    || targetUrl.hash
  ) {
    return null;
  }
  return targetUrl.href;
}

/**
 * `focus()` e `openWindow()` gastam a permissão dada pelo clique, por isso só se chama um deles: `focus()` depois de o
 * separador mudar de página, ou `openWindow()` quando não há um separador que possa navegar.
 */
async function openNotificationTarget(targetUrl) {
  // Sem `includeUncontrolled`: `navigate()` é sempre rejeitado num separador que este service worker não controla.
  const [controlledClient] = await self.clients.matchAll({ type: "window" });
  const navigatedClient = controlledClient ? await navigateClient(controlledClient, targetUrl) : null;

  return navigatedClient ? navigatedClient.focus() : self.clients.openWindow(targetUrl);
}

/** Devolve o cliente da página nova, porque o anterior deixa de existir, ou `null` se não foi possível navegar. */
async function navigateClient(client, targetUrl) {
  try {
    return await client.navigate(targetUrl);
  } catch {
    return null;
  }
}
