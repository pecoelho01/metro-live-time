import type { Page } from "@playwright/test";
import { WEB_PUSH_STORAGE_KEY, type StoredWebPushPreferences } from "@/app/(metro)/[network]/lib/web-push";
import { seedLocalStorage } from "../fixtures/storage";
import { expect } from "../fixtures/test";

/** Chave pública de teste: 65 bytes que começam por 4, o formato que a aplicação valida. */
const TEST_VAPID_KEY = Buffer.from([4, ...new Array<number>(64).fill(1)]).toString("base64url");

export const ACTIVE_PREFERENCES: StoredWebPushPreferences = {
  installationId: "web-123e4567-e89b-42d3-a456-426614174000",
  enabled: true,
  network: "lisboa",
  lines: ["Azul", "Verde"],
};

export function pushLossNotice(page: Page) {
  return page.locator(".push-loss-notice");
}

interface SimulatedWebPush {
  permission: NotificationPermission;
  /** Por omissão, a subscrição já não existe. */
  isSubscribed?: boolean;
}

/** Simula um browser com Web Push; uma subscrição nova mantém-se entre carregamentos. */
export async function simulateWebPush(page: Page, { permission, isSubscribed = false }: SimulatedWebPush) {
  await page.addInitScript(({ initialPermission, startsSubscribed, vapidKey }) => {
    const subscribedKey = "e2e-push-subscribed";
    if (startsSubscribed) sessionStorage.setItem(subscribedKey, "true");

    // No build do CI a chave não está definida e o código do cliente lê-a de `process.env`.
    Reflect.set(window, "process", { env: { NEXT_PUBLIC_WEB_PUSH_VAPID_PUBLIC_KEY: vapidKey } });

    const applicationServerKey = Uint8Array.from(
      atob(vapidKey.replace(/-/g, "+").replace(/_/g, "/")),
      (character) => character.charCodeAt(0),
    ).buffer;
    const subscription = {
      options: { applicationServerKey, userVisibleOnly: true },
      toJSON: () => ({ endpoint: "https://push.example/e2e", keys: { auth: "auth", p256dh: "p256dh" } }),
      unsubscribe: async () => {
        sessionStorage.removeItem(subscribedKey);
        return true;
      },
    };
    const pushManager = {
      getSubscription: async () => (sessionStorage.getItem(subscribedKey) ? subscription : null),
      subscribe: async () => {
        sessionStorage.setItem(subscribedKey, "true");
        return subscription;
      },
    };
    const registration = { pushManager };

    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: { ready: Promise.resolve(registration), register: async () => registration },
    });
    Object.defineProperty(window, "PushManager", { configurable: true, value: class {} });
    Object.defineProperty(window, "Notification", {
      configurable: true,
      value: { permission: initialPermission, requestPermission: async () => initialPermission },
    });
  }, { initialPermission: permission, startsSubscribed: isSubscribed, vapidKey: TEST_VAPID_KEY });
}

/** O aviso de que a alteração dos alertas de uma linha não ficou guardada. */
export function lineNotificationFailure(page: Page, line: string) {
  return page.getByRole("status").filter({
    hasText: `Não foi possível guardar a alteração dos alertas da Linha ${line}.`,
  });
}

/** Faz o browser já ter as notificações ativas, com alertas nas linhas de `ACTIVE_PREFERENCES`. */
export async function seedActiveNotifications(page: Page) {
  await simulateWebPush(page, { permission: "granted", isSubscribed: true });
  await seedLocalStorage(page, { [WEB_PUSH_STORAGE_KEY]: JSON.stringify(ACTIVE_PREFERENCES) });
}

/** Abre a página das linhas com notificações ativas e espera que os sinos fiquem disponíveis. */
export async function openLinesWithActiveNotifications(page: Page) {
  await seedActiveNotifications(page);
  await page.goto("/lisboa/linhas");
  await expect(page.getByRole("button", { name: "Desativar alertas da Linha Azul" })).toBeEnabled();
}

/** Abre a página com notificações ativas que o browser entretanto cancelou, e espera pelo aviso. */
export async function openWithLostNotifications(
  page: Page,
  path: string,
  { permission }: { permission: NotificationPermission },
) {
  await simulateWebPush(page, { permission });
  await seedLocalStorage(page, { [WEB_PUSH_STORAGE_KEY]: JSON.stringify(ACTIVE_PREFERENCES) });
  await page.goto(path);
  await expect(pushLossNotice(page)).toContainText("Deixaste de receber avisos de perturbações.");
}

export async function readWebPushPreferences(page: Page): Promise<unknown> {
  const storedText = await page.evaluate((key) => localStorage.getItem(key), WEB_PUSH_STORAGE_KEY);
  return JSON.parse(storedText ?? "null");
}
