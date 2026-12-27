// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NotificationSettings } from "@/app/(metro)/[network]/definicoes/ui/NotificationSettings";
import { WEB_PUSH_STORAGE_KEY, type StoredWebPushPreferences } from "@/app/(metro)/[network]/lib/web-push";
import { WebPushLossNotice } from "@/app/(metro)/[network]/ui/WebPushLossNotice";
import { WebPushProvider } from "@/app/(metro)/[network]/ui/WebPushProvider";
import { getNetworkBySlug } from "@/app/lib/metro/config";
import type { NetworkSlug } from "@/app/lib/metro/types";
import { createMemoryStorage } from "../../../lib/memory-storage";

const { navigation, vapidKeyBytes } = vi.hoisted(() => {
  const keyBytes = new Uint8Array(65).fill(1);
  keyBytes[0] = 4;
  // O provider lê a chave quando o módulo é importado, por isso tem de existir antes dos imports.
  process.env.NEXT_PUBLIC_WEB_PUSH_VAPID_PUBLIC_KEY = Buffer.from(keyBytes).toString("base64url");
  return { navigation: { pathname: "/lisboa" }, vapidKeyBytes: keyBytes };
});
vi.mock("next/navigation", () => ({ usePathname: () => navigation.pathname }));

const TITLE = "Deixaste de receber avisos de perturbações.";
const REVOKED_MESSAGE = "A permissão deixou de estar ativa. As notificações foram desativadas.";
const MISSING_MESSAGE = "A subscrição deste browser deixou de existir. Volta a ativar as notificações.";

const activePreferences: StoredWebPushPreferences = {
  installationId: "web-123e4567-e89b-42d3-a456-426614174000",
  enabled: true,
  network: "lisboa",
  lines: ["Azul", "Verde"],
};
const lostPreferences: StoredWebPushPreferences = {
  ...activePreferences,
  enabled: false,
  lossReason: "missing-subscription",
};

let storage: ReturnType<typeof createMemoryStorage>;
let fetchRequest: ReturnType<typeof vi.fn<typeof fetch>>;
let getSubscription: ReturnType<typeof vi.fn<() => Promise<PushSubscription | null>>>;
let subscribe: ReturnType<typeof vi.fn<() => Promise<PushSubscription>>>;
let notificationApi: { permission: NotificationPermission; requestPermission: () => Promise<NotificationPermission> };

describe("aviso de notificações desativadas", () => {
  beforeEach(() => {
    navigation.pathname = "/lisboa";
    storage = createMemoryStorage();
    fetchRequest = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ ok: true })));
    getSubscription = vi.fn(async () => null);
    subscribe = vi.fn(async () => pushSubscriptionStub());
    notificationApi = { permission: "granted", requestPermission: vi.fn(async () => notificationApi.permission) };

    vi.stubGlobal("localStorage", storage);
    vi.stubGlobal("fetch", fetchRequest);
    vi.stubGlobal("isSecureContext", true);
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    vi.stubGlobal("Notification", notificationApi);
    vi.stubGlobal("PushManager", class {});
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: { ready: Promise.resolve({ pushManager: { getSubscription, subscribe } }) },
    });
  });

  afterEach(() => {
    cleanup();
    Reflect.deleteProperty(navigator, "serviceWorker");
    vi.unstubAllGlobals();
  });

  it("aparece quando o browser já não tem a subscrição e mantém-se nos carregamentos seguintes", async () => {
    storePreferences(activePreferences);
    await loadPage();

    expect(screen.getByRole("status").textContent).toContain(TITLE);
    expect(storedPreferences()).toEqual(lostPreferences);

    await loadPage();
    expect(screen.getByText(TITLE)).toBeTruthy();
    expect(sentMethods()).toEqual(["DELETE"]);
  });

  it("com a permissão bloqueada, explica o motivo e leva às Definições em vez de oferecer Reativar", async () => {
    notificationApi.permission = "denied";
    storePreferences(activePreferences);
    await loadPage();

    expect(storedPreferences()).toEqual({ ...lostPreferences, lossReason: "revoked-permission" });
    expect(screen.getByText(/Volta a autorizá-las nas definições do browser/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Ver Definições" }).getAttribute("href")).toBe("/lisboa/definicoes");
    expect(screen.queryByRole("button", { name: "Reativar" })).toBeNull();
  });

  it("com a permissão por pedir, Reativar volta a pedi-la", async () => {
    notificationApi.permission = "default";
    notificationApi.requestPermission = vi.fn(async () => {
      notificationApi.permission = "granted";
      return notificationApi.permission;
    });
    storePreferences(activePreferences);
    await loadPage();
    expect(notificationApi.requestPermission).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Reativar" }));
    await waitFor(() => expect(screen.queryByText(TITLE)).toBeNull());
    expect(notificationApi.requestPermission).toHaveBeenCalledOnce();
    expect(storedPreferences()).toEqual(activePreferences);
  });

  it("deixa de oferecer Reativar quando a pessoa recusa o pedido de permissão", async () => {
    notificationApi.permission = "default";
    notificationApi.requestPermission = async () => {
      notificationApi.permission = "denied";
      return notificationApi.permission;
    };
    storePreferences(lostPreferences);
    await loadPage();

    fireEvent.click(screen.getByRole("button", { name: "Reativar" }));
    expect(await screen.findByRole("link", { name: "Ver Definições" })).toBeTruthy();
    expect(screen.getByText(TITLE)).toBeTruthy();
  });

  it("Reativar mantém as linhas, não envia o motivo da perda e retira o aviso", async () => {
    storePreferences(lostPreferences);
    await loadPage();

    fireEvent.click(screen.getByRole("button", { name: "Reativar" }));
    await waitFor(() => expect(screen.queryByText(TITLE)).toBeNull());

    expect(storedPreferences()).toEqual(activePreferences);
    const sentPreferences = JSON.parse(String(fetchRequest.mock.calls[0][1]?.body));
    expect(sentPreferences).toMatchObject({ enabled: true, lines: ["Azul", "Verde"] });
    expect(sentPreferences).not.toHaveProperty("lossReason");
  });

  it("quando Reativar falha, mantém o aviso e mostra o motivo", async () => {
    storePreferences(lostPreferences);
    await loadPage();
    expect(screen.getByRole("status").textContent).not.toContain(MISSING_MESSAGE);

    fetchRequest.mockResolvedValueOnce(new Response(JSON.stringify({ message: "Servidor em baixo." }), { status: 503 }));
    fireEvent.click(screen.getByRole("button", { name: "Reativar" }));

    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("Servidor em baixo."));
    expect(screen.getByRole("button", { name: "Reativar" })).toBeTruthy();
    expect(storedPreferences()).toEqual(lostPreferences);
  });

  it("Dispensar retira o aviso de vez e conserva as linhas", async () => {
    storePreferences(lostPreferences);
    await loadPage();
    fireEvent.click(screen.getByRole("button", { name: "Dispensar" }));

    expect(screen.queryByText(TITLE)).toBeNull();
    expect(storedPreferences()).toEqual({ ...activePreferences, enabled: false });
    await loadPage();
    expect(screen.queryByText(TITLE)).toBeNull();
  });

  it("volta a aparecer com uma nova perda depois de dispensado", async () => {
    storePreferences({ ...activePreferences, enabled: false });
    await loadPage();
    expect(screen.queryByText(TITLE)).toBeNull();

    storePreferences(activePreferences);
    await loadPage();
    expect(screen.getByText(TITLE)).toBeTruthy();
  });

  it("Dispensar não desfaz uma reativação feita noutro separador", async () => {
    storePreferences(lostPreferences);
    await loadPage();
    storePreferences(activePreferences);
    fireEvent.click(screen.getByRole("button", { name: "Dispensar" }));

    expect(screen.queryByText(TITLE)).toBeNull();
    expect(storedPreferences()).toEqual(activePreferences);
  });

  it("não aparece a quem desativa as notificações na aplicação", async () => {
    getSubscription.mockResolvedValue(pushSubscriptionStub());
    storePreferences(activePreferences);
    navigation.pathname = "/lisboa/definicoes";
    await loadPage();
    fireEvent.click(screen.getByRole("switch", { name: "Ativas" }));
    await screen.findByRole("switch", { name: "Desativadas" });
    await waitUntilIdle();
    expect(storedPreferences()).toEqual({ ...activePreferences, enabled: false });

    navigation.pathname = "/lisboa";
    getSubscription.mockResolvedValue(null);
    await loadPage();
    expect(screen.queryByText(TITLE)).toBeNull();
  });

  it("não aparece a quem nunca ativou as notificações", async () => {
    await loadPage();
    expect(screen.queryByText(TITLE)).toBeNull();
    expect(fetchRequest).not.toHaveBeenCalled();
  });

  it("não aparece quando só a sincronização inicial falha", async () => {
    getSubscription.mockResolvedValue(pushSubscriptionStub());
    fetchRequest.mockRejectedValueOnce(new Error("offline"));
    storePreferences(activePreferences);
    await loadPage();

    expect(screen.queryByText(TITLE)).toBeNull();
    expect(storedPreferences()).toEqual(activePreferences);
  });

  it.each<[NotificationPermission, string]>([
    ["granted", "missing-subscription"],
    ["denied", "revoked-permission"],
  ])("sem rede e com a permissão %s, não grava nada e volta a tentar", async (permission, lossReason) => {
    notificationApi.permission = permission;
    fetchRequest.mockRejectedValueOnce(new Error("offline"));
    storePreferences(activePreferences);
    await loadPage();
    expect(screen.queryByText(TITLE)).toBeNull();
    expect(storedPreferences()).toEqual(activePreferences);

    await loadPage();
    expect(screen.getByText(TITLE)).toBeTruthy();
    expect(storedPreferences()).toMatchObject({ enabled: false, lossReason });
  });

  it("aparece e pode ser dispensado mesmo sem conseguir escrever no armazenamento", async () => {
    storePreferences(activePreferences);
    vi.stubGlobal("localStorage", { ...storage, setItem: () => { throw new Error("full"); } });
    await loadPage();
    expect(screen.getByText(TITLE)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Dispensar" }));
    expect(screen.queryByText(TITLE)).toBeNull();
  });

  it("não aparece quando o armazenamento não pode ser lido", async () => {
    vi.stubGlobal("localStorage", { ...storage, getItem: () => { throw new Error("blocked"); } });
    await loadPage();
    expect(screen.queryByText(TITLE)).toBeNull();
  });

  it.each([
    ["missing-subscription", MISSING_MESSAGE],
    ["revoked-permission", REVOKED_MESSAGE],
  ] as const)("nas Definições só o cartão mostra o motivo %s, e ativar retira-o", async (lossReason, message) => {
    navigation.pathname = "/lisboa/definicoes";
    storePreferences({ ...lostPreferences, lossReason });
    await loadPage();
    expect(screen.getByRole("alert").textContent).toBe(message);
    expect(screen.queryByText(TITLE)).toBeNull();

    fireEvent.click(screen.getByRole("switch", { name: "Desativadas" }));
    await screen.findByRole("switch", { name: "Ativas" });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(storedPreferences()).toEqual(activePreferences);
  });

  it("no Porto, ignora e conserva as preferências de Lisboa", async () => {
    navigation.pathname = "/porto";
    notificationApi.permission = "denied";
    for (const preferences of [activePreferences, lostPreferences]) {
      storePreferences(preferences);
      await loadPage("porto");
      expect(screen.queryByText(TITLE)).toBeNull();
      expect(storedPreferences()).toEqual(preferences);
    }
    expect(fetchRequest).not.toHaveBeenCalled();
  });
});

/** Cada carregamento completo da página monta o provider de novo; o cartão das Definições mostra quando acaba. */
async function loadPage(networkSlug: NetworkSlug = "lisboa") {
  const network = getNetworkBySlug(networkSlug);
  if (!network) throw new Error(`A configuração de ${networkSlug} não existe.`);

  cleanup();
  const isSettingsPage = navigation.pathname.endsWith("/definicoes");
  const { container } = render(
    <WebPushProvider network={network}>
      <WebPushLossNotice network={network} />
      <div hidden={!isSettingsPage}><NotificationSettings network={network} /></div>
    </WebPushProvider>,
  );
  await waitUntilIdle(container);
}

async function waitUntilIdle(container: HTMLElement = document.body) {
  await waitFor(() => {
    expect(container.querySelector(".settings-card")?.getAttribute("aria-busy")).toBe("false");
  });
}

function storePreferences(preferences: StoredWebPushPreferences) {
  storage.setItem(WEB_PUSH_STORAGE_KEY, JSON.stringify(preferences));
}

function storedPreferences() {
  return JSON.parse(storage.getItem(WEB_PUSH_STORAGE_KEY) ?? "null");
}

function sentMethods() {
  return fetchRequest.mock.calls.map(([, request]) => request?.method);
}

function pushSubscriptionStub(): PushSubscription {
  const endpoint = "https://push.example/subscription";
  return {
    endpoint,
    expirationTime: null,
    options: { applicationServerKey: vapidKeyBytes.buffer, userVisibleOnly: true },
    toJSON: () => ({ endpoint, expirationTime: null, keys: { auth: "auth-key", p256dh: "p256dh-key" } }),
    unsubscribe: vi.fn(async () => true),
  } as unknown as PushSubscription;
}
