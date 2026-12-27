import { describe, expect, it, vi } from "vitest";
import { getNetworkBySlug } from "@/app/lib/metro/config";
import {
  WEB_PUSH_STORAGE_KEY,
  clearWebPushPreferences,
  detectWebPushSupport,
  disableWebPush,
  loadWebPushPreferences,
  requestWebPushSubscription,
  saveWebPushPreferences,
  synchronizeWebPushPreferences,
  waitForReadyServiceWorker,
  type StoredWebPushPreferences,
} from "@/app/(metro)/[network]/lib/web-push";

const network = getNetworkBySlug("lisboa");
if (!network) throw new Error("A configuração de Lisboa não existe.");

const preferences: StoredWebPushPreferences = {
  installationId: "web-123e4567-e89b-42d3-a456-426614174000",
  enabled: true,
  network: "lisboa",
  lines: ["Azul"],
};

describe("suporte Web Push", () => {
  it("deteta todas as APIs necessárias num contexto seguro", () => {
    expect(detectWebPushSupport({
      isSecureContext: true,
      navigator: { serviceWorker: {} } as Navigator,
      notificationApi: {} as typeof Notification,
      pushManagerApi: {} as typeof PushManager,
    })).toEqual({ supported: true, requiresHomeScreenInstallation: false });
  });

  it("não considera Web Push disponível sem PushManager", () => {
    expect(detectWebPushSupport({
      isSecureContext: true,
      navigator: { serviceWorker: {} } as Navigator,
      notificationApi: {} as typeof Notification,
    }).supported).toBe(false);
  });

  it("indica instalação no ecrã principal num iPhone sem as APIs", () => {
    expect(detectWebPushSupport({
      isSecureContext: true,
      navigator: { maxTouchPoints: 5, platform: "iPhone", serviceWorker: {} } as Navigator,
      matchMedia: () => ({ matches: false }) as MediaQueryList,
    })).toEqual({ supported: false, requiresHomeScreenInstallation: true });
  });
});

describe("subscrição Web Push", () => {
  it("pede permissão apenas quando a ativação é invocada no estado default", async () => {
    const requestPermission = vi.fn().mockResolvedValue("default");
    const registration = registrationStub();

    await expect(requestWebPushSubscription({
      registration,
      vapidPublicKey: vapidPublicKey(),
      notificationApi: { permission: "default", requestPermission },
    })).rejects.toThrow("não foi concedida");

    expect(requestPermission).toHaveBeenCalledOnce();
    expect(registration.pushManager.subscribe).not.toHaveBeenCalled();
  });

  it("não volta a pedir uma permissão bloqueada", async () => {
    const requestPermission = vi.fn();
    await expect(requestWebPushSubscription({
      registration: registrationStub(),
      vapidPublicKey: vapidPublicKey(),
      notificationApi: { permission: "denied", requestPermission },
    })).rejects.toThrow("bloqueada");
    expect(requestPermission).not.toHaveBeenCalled();
  });

  it("reutiliza uma subscrição existente com a mesma chave", async () => {
    const publicKey = vapidPublicKey();
    const existingSubscription = pushSubscriptionStub(publicKeyBytes());
    const registration = registrationStub(existingSubscription);
    const requestPermission = vi.fn();

    await expect(requestWebPushSubscription({
      registration,
      vapidPublicKey: publicKey,
      notificationApi: { permission: "granted", requestPermission },
    })).resolves.toBe(existingSubscription);

    expect(requestPermission).not.toHaveBeenCalled();
    expect(registration.pushManager.subscribe).not.toHaveBeenCalled();
  });

  it("substitui uma subscrição com outra chave", async () => {
    const existingSubscription = pushSubscriptionStub(new Uint8Array(65).fill(9));
    const newSubscription = pushSubscriptionStub(publicKeyBytes());
    const registration = registrationStub(existingSubscription, newSubscription);

    await expect(requestWebPushSubscription({
      registration,
      vapidPublicKey: vapidPublicKey(),
      notificationApi: { permission: "granted", requestPermission: vi.fn() },
    })).resolves.toBe(newSubscription);

    expect(existingSubscription.unsubscribe).toHaveBeenCalledOnce();
    expect(registration.pushManager.subscribe).toHaveBeenCalledWith({
      userVisibleOnly: true,
      applicationServerKey: expect.any(Uint8Array),
    });
  });

  it("cria uma subscrição nova quando ainda não existe", async () => {
    const newSubscription = pushSubscriptionStub(publicKeyBytes());
    const registration = registrationStub(null, newSubscription);

    await expect(requestWebPushSubscription({
      registration,
      vapidPublicKey: vapidPublicKey(),
      notificationApi: { permission: "granted", requestPermission: vi.fn() },
    })).resolves.toBe(newSubscription);

    expect(registration.pushManager.subscribe).toHaveBeenCalledOnce();
  });

  it("cancela a subscrição ao desativar", async () => {
    const subscription = pushSubscriptionStub(publicKeyBytes());
    const fetchRequest = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true })));
    await expect(disableWebPush(preferences, registrationStub(subscription), { fetchRequest }))
      .resolves.toEqual({ ...preferences, enabled: false });
    expect(subscription.unsubscribe).toHaveBeenCalledOnce();
    const request = fetchRequest.mock.calls[0][1] as RequestInit;
    expect(JSON.parse(String(request.body))).toMatchObject({ enabled: false });
  });

  it("remove o registo backend ao desativar uma subscrição local inexistente", async () => {
    const fetchRequest = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true })));
    await disableWebPush(preferences, registrationStub(null), { fetchRequest });
    expect(fetchRequest).toHaveBeenCalledWith("/api/web/notifications", expect.objectContaining({
      method: "DELETE",
    }));
  });
});

describe("persistência e sincronização Web Push", () => {
  it("limita a espera pelo service worker", async () => {
    const ready = new Promise<ServiceWorkerRegistration>(() => undefined);
    await expect(waitForReadyServiceWorker({ ready }, 1)).rejects.toThrow("não ficou disponível");
  });

  it("guarda e lê preferências versionadas", () => {
    const stored = new Map<string, string>();
    const storage = {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
    };

    saveWebPushPreferences(storage, preferences);
    expect(stored.has(WEB_PUSH_STORAGE_KEY)).toBe(true);
    expect(loadWebPushPreferences(storage, network)).toEqual(preferences);
  });

  it("rejeita identificadores e linhas inválidos guardados localmente", () => {
    const storedPreferences = (overrides: Record<string, unknown>) => ({
      getItem: () => JSON.stringify({ ...preferences, ...overrides }),
    });

    expect(() => loadWebPushPreferences(storedPreferences({
      installationId: "web-------------------------------------",
    }), network)).toThrow("formato inválido");
    expect(() => loadWebPushPreferences(storedPreferences({ lines: ["Roxa"] }), network))
      .toThrow("linhas inválidas");
  });

  it("lê o motivo da perda e ignora um motivo desconhecido sem perder as preferências", () => {
    const disabledPreferences = { ...preferences, enabled: false };
    const loadWithLossReason = (lossReason: unknown, enabled = false) => loadWebPushPreferences({
      getItem: () => JSON.stringify({ ...preferences, enabled, lossReason }),
    }, network);

    expect(loadWithLossReason("revoked-permission"))
      .toEqual({ ...disabledPreferences, lossReason: "revoked-permission" });
    expect(loadWithLossReason("outro")).toEqual(disabledPreferences);
    expect(loadWithLossReason("revoked-permission", true)).toEqual(preferences);
  });

  it("reporta erros explícitos de leitura, escrita e remoção", () => {
    expect(() => loadWebPushPreferences({ getItem: () => { throw new Error("blocked"); } }, network))
      .toThrow("ler as preferências");
    expect(() => saveWebPushPreferences({ setItem: () => { throw new Error("full"); } }, preferences))
      .toThrow("guardar as preferências");
    expect(() => clearWebPushPreferences({ removeItem: () => { throw new Error("blocked"); } }))
      .toThrow("remover as preferências");
  });

  it("sincroniza linhas sem expor dados na resposta", async () => {
    const fetchRequest = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true })));
    const subscription = pushSubscriptionStub(publicKeyBytes());

    await synchronizeWebPushPreferences(preferences, subscription, { fetchRequest });

    expect(fetchRequest).toHaveBeenCalledWith("/api/web/notifications", expect.objectContaining({
      method: "POST",
    }));
    const request = fetchRequest.mock.calls[0][1] as RequestInit;
    expect(JSON.parse(String(request.body))).toMatchObject({
      installationId: preferences.installationId,
      lines: ["Azul"],
      subscription: { endpoint: "https://push.example/subscription" },
    });
  });

  it("traduz erros de rede e respostas HTTP", async () => {
    const subscription = pushSubscriptionStub(publicKeyBytes());
    await expect(synchronizeWebPushPreferences(preferences, subscription, {
      fetchRequest: vi.fn().mockRejectedValue(new Error("offline")),
    })).rejects.toThrow("offline");
    await expect(synchronizeWebPushPreferences(preferences, subscription, {
      fetchRequest: vi.fn().mockResolvedValue(new Response(
        JSON.stringify({ message: "Serviço temporariamente indisponível." }),
        { status: 503 },
      )),
    })).rejects.toThrow("Serviço temporariamente indisponível");
  });
});

function registrationStub(
  existingSubscription: PushSubscription | null = null,
  newSubscription: PushSubscription = pushSubscriptionStub(publicKeyBytes()),
): ServiceWorkerRegistration {
  return {
    pushManager: {
      getSubscription: vi.fn().mockResolvedValue(existingSubscription),
      subscribe: vi.fn().mockResolvedValue(newSubscription),
    },
  } as unknown as ServiceWorkerRegistration;
}

function pushSubscriptionStub(applicationServerKey: Uint8Array): PushSubscription {
  return {
    endpoint: "https://push.example/subscription",
    expirationTime: null,
    options: { applicationServerKey: applicationServerKey.buffer, userVisibleOnly: true },
    toJSON: () => ({
      endpoint: "https://push.example/subscription",
      expirationTime: null,
      keys: { auth: "abcdefghijklmnopqrstuv", p256dh: "A".repeat(87) },
    }),
    unsubscribe: vi.fn().mockResolvedValue(true),
  } as unknown as PushSubscription;
}

function publicKeyBytes(): Uint8Array {
  const bytes = new Uint8Array(65);
  bytes[0] = 4;
  for (let index = 1; index < bytes.length; index += 1) bytes[index] = index;
  return bytes;
}

function vapidPublicKey(): string {
  let binary = "";
  for (const byte of publicKeyBytes()) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
