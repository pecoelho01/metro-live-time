import type { NetworkConfig, NetworkSlug } from "@/app/lib/metro/types";
import { isRecord } from "@/app/lib/records";

export const WEB_PUSH_STORAGE_KEY = "metrolivetime.web-push.preferences.v1";
export const WEB_PUSH_SYNC_STORAGE_KEY = "metrolivetime.web-push.sync.v1";

const WEB_PUSH_API_PATH = "/api/web/notifications";
const INSTALLATION_ID_PATTERN = /^web-[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SERVICE_WORKER_READY_TIMEOUT_MS = 10_000;
const SYNC_VALIDITY_MS = 6 * 60 * 60 * 1000;

export type WebPushPermission = NotificationPermission | "unsupported";

/** Motivo por que as notificações deixaram de funcionar sem a pessoa as desativar na aplicação. */
export type WebPushLossReason = "missing-subscription" | "revoked-permission";

export interface StoredWebPushPreferences {
  installationId: string;
  enabled: boolean;
  network: NetworkSlug;
  lines: string[];
  /** Existe enquanto a pessoa não responder ao aviso: reativar ou dispensar. */
  lossReason?: WebPushLossReason;
}

export interface WebPushSupport {
  supported: boolean;
  requiresHomeScreenInstallation: boolean;
}

export interface SerializedPushSubscription {
  endpoint: string;
  expirationTime: number | null;
  keys: { auth: string; p256dh: string };
}

interface WebPushSyncRecord {
  hash: string;
  syncedAt: number;
}

interface WebPushBrowserScope {
  isSecureContext: boolean;
  navigator: Navigator;
  notificationApi?: typeof Notification;
  pushManagerApi?: typeof PushManager;
  matchMedia?: (query: string) => MediaQueryList;
}

interface WebPushRequestDependencies {
  fetchRequest?: typeof fetch;
}

export function detectWebPushSupport({
  isSecureContext,
  navigator,
  notificationApi,
  pushManagerApi,
  matchMedia,
}: WebPushBrowserScope): WebPushSupport {
  const hasServiceWorker = "serviceWorker" in navigator;
  const hasRequiredApis = Boolean(
    isSecureContext
    && hasServiceWorker
    && notificationApi
    && pushManagerApi,
  );

  return {
    supported: hasRequiredApis,
    requiresHomeScreenInstallation: !hasRequiredApis
      && isIosLike(navigator)
      && !isStandalone(navigator, matchMedia),
  };
}

export function browserWebPushSupport(): WebPushSupport {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return { supported: false, requiresHomeScreenInstallation: false };
  }

  return detectWebPushSupport({
    isSecureContext: window.isSecureContext,
    navigator,
    notificationApi: window.Notification,
    pushManagerApi: window.PushManager,
    matchMedia: window.matchMedia.bind(window),
  });
}

export function currentWebPushPermission(): WebPushPermission {
  return typeof Notification === "undefined" ? "unsupported" : Notification.permission;
}

export function loadWebPushPreferences(
  storage: Pick<Storage, "getItem">,
  network: NetworkConfig,
): StoredWebPushPreferences | null {
  let storedPreferences: string | null;
  try {
    storedPreferences = storage.getItem(WEB_PUSH_STORAGE_KEY);
  } catch {
    throw new Error("Não foi possível ler as preferências guardadas neste browser.");
  }
  if (!storedPreferences) return null;

  let parsedPreferences: unknown;
  try {
    parsedPreferences = JSON.parse(storedPreferences);
  } catch {
    throw new Error("As preferências de notificações guardadas estão danificadas.");
  }

  if (!isStoredWebPushPreferences(parsedPreferences)) {
    throw new Error("As preferências de notificações guardadas têm um formato inválido.");
  }
  if (parsedPreferences.network !== network.slug) return null;
  if (
    parsedPreferences.lines.length > network.statusLines.length
    || parsedPreferences.lines.some((line) => !network.statusLines.includes(line))
  ) {
    throw new Error("As preferências de notificações guardadas têm linhas inválidas.");
  }

  const preferences: StoredWebPushPreferences = {
    installationId: parsedPreferences.installationId,
    enabled: parsedPreferences.enabled,
    network: parsedPreferences.network,
    lines: [...new Set(parsedPreferences.lines)],
  };
  // Um motivo desconhecido só perde o aviso; não invalida as restantes preferências.
  const hasPendingLoss = !preferences.enabled && isWebPushLossReason(parsedPreferences.lossReason);
  return hasPendingLoss ? { ...preferences, lossReason: parsedPreferences.lossReason } : preferences;
}

export function withoutWebPushLoss(preferences: StoredWebPushPreferences): StoredWebPushPreferences {
  const acknowledgedPreferences = { ...preferences };
  delete acknowledgedPreferences.lossReason;
  return acknowledgedPreferences;
}

export function saveWebPushPreferences(
  storage: Pick<Storage, "setItem">,
  preferences: StoredWebPushPreferences,
): void {
  try {
    storage.setItem(WEB_PUSH_STORAGE_KEY, JSON.stringify(preferences));
  } catch {
    throw new Error("Não foi possível guardar as preferências neste browser.");
  }
}

export function clearWebPushPreferences(storage: Pick<Storage, "removeItem">): void {
  try {
    storage.removeItem(WEB_PUSH_STORAGE_KEY);
  } catch {
    throw new Error("Não foi possível remover as preferências guardadas neste browser.");
  }
}

export function createWebPushInstallationId(
  randomUuid: () => string = () => crypto.randomUUID(),
): string {
  return `web-${randomUuid()}`;
}

export async function requestWebPushSubscription({
  registration,
  vapidPublicKey,
  notificationApi = Notification,
}: {
  registration: ServiceWorkerRegistration;
  vapidPublicKey: string;
  notificationApi?: Pick<typeof Notification, "permission" | "requestPermission">;
}): Promise<PushSubscription> {
  if (notificationApi.permission === "denied") {
    throw new Error("A permissão está bloqueada. Autoriza as notificações nas definições do browser.");
  }
  const permission = notificationApi.permission === "granted"
    ? "granted"
    : await notificationApi.requestPermission();
  if (permission !== "granted") {
    throw new Error(
      permission === "denied"
        ? "A permissão está bloqueada. Autoriza as notificações nas definições do browser."
        : "A permissão para notificações não foi concedida.",
    );
  }

  const applicationServerKey = decodeVapidPublicKey(vapidPublicKey);
  const existingSubscription = await registration.pushManager.getSubscription();
  if (existingSubscription && subscriptionUsesKey(existingSubscription, applicationServerKey)) {
    return existingSubscription;
  }
  if (existingSubscription) {
    await existingSubscription.unsubscribe();
  }

  return registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
}

export async function waitForReadyServiceWorker(
  serviceWorker: Pick<ServiceWorkerContainer, "ready">,
  timeoutMilliseconds = SERVICE_WORKER_READY_TIMEOUT_MS,
): Promise<ServiceWorkerRegistration> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timeoutId = setTimeout(() => {
      reject(new Error("O service worker não ficou disponível a tempo."));
    }, timeoutMilliseconds);
  });

  try {
    return await Promise.race([serviceWorker.ready, timeout]);
  } finally {
    clearTimeout(timeoutId);
  }
}

export function serializePushSubscription(
  subscription: PushSubscription,
): SerializedPushSubscription {
  const serializedSubscription = subscription.toJSON();
  const auth = serializedSubscription.keys?.auth;
  const p256dh = serializedSubscription.keys?.p256dh;
  if (!serializedSubscription.endpoint || !auth || !p256dh) {
    throw new Error("O browser devolveu uma subscrição Web Push incompleta.");
  }

  return {
    endpoint: serializedSubscription.endpoint,
    expirationTime: serializedSubscription.expirationTime ?? null,
    keys: { auth, p256dh },
  };
}

export async function synchronizeWebPushPreferences(
  preferences: StoredWebPushPreferences,
  subscription: PushSubscription,
  { fetchRequest = fetch }: WebPushRequestDependencies = {},
): Promise<void> {
  const response = await fetchRequest(WEB_PUSH_API_PATH, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...preferences, subscription: serializePushSubscription(subscription) }),
  });
  await requireSuccessfulNotificationResponse(response);
}

/** Sincroniza com o servidor e regista o que foi enviado, para o próximo carregamento não o repetir. */
export async function synchronizeAndRecordWebPush(
  storage: Pick<Storage, "setItem" | "removeItem">,
  preferences: StoredWebPushPreferences,
  subscription: PushSubscription,
): Promise<void> {
  // Um pedido falhado pode ter chegado ao servidor, por isso o registo anterior deixa de ser fiável.
  clearWebPushSyncRecord(storage);
  await synchronizeWebPushPreferences(preferences, subscription);

  const hash = await hashWebPushState(preferences, subscription);
  if (!hash) return;

  const syncRecord: WebPushSyncRecord = { hash, syncedAt: Date.now() };
  try {
    storage.setItem(WEB_PUSH_SYNC_STORAGE_KEY, JSON.stringify(syncRecord));
  } catch {
    // Sem registo, o próximo carregamento volta a sincronizar; as notificações continuam a funcionar.
  }
}

/** Indica se estas preferências e esta subscrição já foram sincronizadas nas últimas 6 horas. */
export async function isWebPushRecentlySynchronized(
  storage: Pick<Storage, "getItem">,
  preferences: StoredWebPushPreferences,
  subscription: PushSubscription,
): Promise<boolean> {
  const syncRecord = loadWebPushSyncRecord(storage);
  if (!syncRecord) return false;

  const elapsedMilliseconds = Date.now() - syncRecord.syncedAt;
  if (elapsedMilliseconds < 0 || elapsedMilliseconds >= SYNC_VALIDITY_MS) return false;

  return syncRecord.hash === await hashWebPushState(preferences, subscription);
}

export function clearWebPushSyncRecord(storage: Pick<Storage, "removeItem">): void {
  try {
    storage.removeItem(WEB_PUSH_SYNC_STORAGE_KEY);
  } catch {
    // O registo só evita pedidos repetidos: não o conseguir apagar não pode impedir a operação.
  }
}

export async function deleteWebPushSubscription(
  installationId: string,
  { fetchRequest = fetch }: WebPushRequestDependencies = {},
): Promise<void> {
  const response = await fetchRequest(WEB_PUSH_API_PATH, {
    method: "DELETE",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ installationId }),
  });
  await requireSuccessfulNotificationResponse(response);
}

export async function unsubscribeWebPush(
  registration: ServiceWorkerRegistration,
): Promise<boolean> {
  const subscription = await registration.pushManager.getSubscription();
  return subscription ? subscription.unsubscribe() : false;
}

export async function disableWebPush(
  preferences: StoredWebPushPreferences,
  registration: ServiceWorkerRegistration,
  dependencies: WebPushRequestDependencies = {},
): Promise<StoredWebPushPreferences> {
  const subscription = await registration.pushManager.getSubscription();
  const disabledPreferences = { ...preferences, enabled: false };
  if (subscription) {
    await synchronizeWebPushPreferences(disabledPreferences, subscription, dependencies);
    await subscription.unsubscribe();
  } else {
    await deleteWebPushSubscription(preferences.installationId, dependencies);
  }
  return disabledPreferences;
}

export function permissionLabel(permission: WebPushPermission): string {
  switch (permission) {
    case "granted":
      return "Autorizada";
    case "denied":
      return "Bloqueada";
    case "default":
      return "Ainda não pedida";
    case "unsupported":
      return "Não suportada";
  }
}

function loadWebPushSyncRecord(storage: Pick<Storage, "getItem">): WebPushSyncRecord | null {
  try {
    const syncRecord: unknown = JSON.parse(storage.getItem(WEB_PUSH_SYNC_STORAGE_KEY) ?? "null");
    return isWebPushSyncRecord(syncRecord) ? syncRecord : null;
  } catch {
    // Um registo ilegível equivale a não haver registo: as preferências voltam a ser sincronizadas.
    return null;
  }
}

/** Resume o estado enviado ao servidor, para o endpoint nunca ficar legível no armazenamento. */
async function hashWebPushState(
  preferences: StoredWebPushPreferences,
  subscription: PushSubscription,
): Promise<string | null> {
  const synchronizedState = JSON.stringify([
    preferences.installationId,
    preferences.enabled,
    preferences.network,
    [...preferences.lines].sort((firstLine, secondLine) => firstLine.localeCompare(secondLine)),
    serializePushSubscription(subscription),
  ]);
  try {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(synchronizedState));
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  } catch {
    // Sem hash não há registo, e cada carregamento sincroniza como se fosse o primeiro.
    return null;
  }
}

function decodeVapidPublicKey(publicKey: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]{80,120}$/.test(publicKey)) {
    throw new Error("As notificações Web Push ainda não estão configuradas.");
  }

  const padding = "=".repeat((4 - publicKey.length % 4) % 4);
  const base64 = (publicKey + padding).replace(/-/g, "+").replace(/_/g, "/");
  let decoded: string;
  try {
    decoded = atob(base64);
  } catch {
    throw new Error("A chave pública Web Push configurada é inválida.");
  }

  const keyBytes = Uint8Array.from(decoded, (character) => character.charCodeAt(0));
  if (keyBytes.length !== 65 || keyBytes[0] !== 4) {
    throw new Error("A chave pública Web Push configurada é inválida.");
  }
  return keyBytes;
}

function subscriptionUsesKey(
  subscription: PushSubscription,
  expectedKey: Uint8Array<ArrayBuffer>,
): boolean {
  const currentKey = subscription.options.applicationServerKey;
  if (!currentKey) return false;

  const currentBytes = new Uint8Array(currentKey);
  return currentBytes.length === expectedKey.length
    && currentBytes.every((byte, index) => byte === expectedKey[index]);
}

async function requireSuccessfulNotificationResponse(response: Response): Promise<void> {
  if (response.ok) return;

  let message = "Não foi possível sincronizar as notificações com o servidor.";
  try {
    const responseBody: unknown = await response.json();
    if (
      typeof responseBody === "object"
      && responseBody !== null
      && "message" in responseBody
      && typeof responseBody.message === "string"
      && responseBody.message.trim()
    ) {
      message = responseBody.message;
    }
  } catch {
    // A mensagem segura por defeito não depende do formato da resposta.
  }
  throw new Error(message);
}

function isWebPushSyncRecord(syncRecord: unknown): syncRecord is WebPushSyncRecord {
  return isRecord(syncRecord)
    && typeof syncRecord.hash === "string"
    && typeof syncRecord.syncedAt === "number";
}

function isStoredWebPushPreferences(preferences: unknown): preferences is StoredWebPushPreferences {
  if (!isRecord(preferences)) {
    return false;
  }

  const hasKnownNetwork = preferences.network === "lisboa" || preferences.network === "porto";
  return typeof preferences.installationId === "string"
    && INSTALLATION_ID_PATTERN.test(preferences.installationId)
    && typeof preferences.enabled === "boolean"
    && hasKnownNetwork
    && Array.isArray(preferences.lines)
    && preferences.lines.every((line) => typeof line === "string");
}

function isWebPushLossReason(lossReason: unknown): lossReason is WebPushLossReason {
  return lossReason === "missing-subscription" || lossReason === "revoked-permission";
}

function isIosLike(navigatorValue: Navigator): boolean {
  const platform = navigatorValue.platform || "";
  return /iPhone|iPad|iPod/.test(platform)
    || (platform === "MacIntel" && navigatorValue.maxTouchPoints > 1);
}

function isStandalone(
  navigatorValue: Navigator,
  matchMedia?: (query: string) => MediaQueryList,
): boolean {
  // `navigator.standalone` só existe no Safari para iOS, por isso não está nos tipos do DOM.
  const isIosStandalone = "standalone" in navigatorValue && navigatorValue.standalone === true;
  return isIosStandalone
    || matchMedia?.("(display-mode: standalone)").matches === true;
}
