// @vitest-environment jsdom

import { webcrypto } from "node:crypto";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  WEB_PUSH_STORAGE_KEY,
  WEB_PUSH_SYNC_STORAGE_KEY,
  type StoredWebPushPreferences,
} from "@/app/(metro)/[network]/lib/web-push";
import { useWebPush, WebPushProvider } from "@/app/(metro)/[network]/ui/WebPushProvider";
import { getNetworkBySlug } from "@/app/lib/metro/config";
import { createMemoryStorage } from "../../../lib/memory-storage";

const { vapidKeyBytes } = vi.hoisted(() => {
  const keyBytes = new Uint8Array(65).fill(1);
  keyBytes[0] = 4;
  // O provider lê a chave quando o módulo é importado, por isso tem de existir antes dos imports.
  process.env.NEXT_PUBLIC_WEB_PUSH_VAPID_PUBLIC_KEY = Buffer.from(keyBytes).toString("base64url");
  return { vapidKeyBytes: keyBytes };
});

const network = getNetworkBySlug("lisboa");
if (!network) throw new Error("A configuração de Lisboa não existe.");
const lisbonNetwork = network;

const NOW = new Date("2026-12-01T12:00:00Z").getTime();
const SYNC_VALIDITY_MS = 6 * 60 * 60 * 1000;
const ENDPOINT = "https://push.example/subscription";

const preferences: StoredWebPushPreferences = {
  installationId: "web-123e4567-e89b-42d3-a456-426614174000",
  enabled: true,
  network: "lisboa",
  lines: ["Azul", "Verde"],
};

let storage: ReturnType<typeof createMemoryStorage>;
let fetchRequest: ReturnType<typeof vi.fn<typeof fetch>>;
let getSubscription: ReturnType<typeof vi.fn<() => Promise<PushSubscription | null>>>;
let notificationApi: { permission: NotificationPermission };

describe("sincronização das notificações Web Push", () => {
  beforeEach(() => {
    storage = createMemoryStorage();
    fetchRequest = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ ok: true })));
    getSubscription = vi.fn(async () => pushSubscriptionStub());
    notificationApi = { permission: "granted" };

    vi.spyOn(Date, "now").mockReturnValue(NOW);
    vi.stubGlobal("localStorage", storage);
    vi.stubGlobal("fetch", fetchRequest);
    vi.stubGlobal("crypto", webcrypto);
    vi.stubGlobal("isSecureContext", true);
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    vi.stubGlobal("Notification", notificationApi);
    vi.stubGlobal("PushManager", class {});
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: { ready: Promise.resolve({ pushManager: { getSubscription } }) },
    });
    storePreferences(preferences);
  });

  afterEach(() => {
    cleanup();
    Reflect.deleteProperty(navigator, "serviceWorker");
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("faz um só POST em cinco carregamentos sem alterações", async () => {
    for (let pageLoad = 0; pageLoad < 5; pageLoad += 1) await loadPage();

    expect(sentMethods()).toEqual(["POST"]);
    expect(getSubscription).toHaveBeenCalledTimes(5);
  });

  it("não depende da ordem das linhas", async () => {
    await loadPage();
    storePreferences({ ...preferences, lines: ["Verde", "Azul"] });
    await loadPage();

    expect(sentMethods()).toEqual(["POST"]);
  });

  it("guarda só o hash e a data, sem o endpoint", async () => {
    await loadPage();

    expect(storedSyncRecord()).toEqual({ hash: expect.stringMatching(/^[0-9a-f]{64}$/), syncedAt: NOW });
  });

  it("volta a sincronizar ao fim de 6 horas, e não antes", async () => {
    await loadPage();
    vi.mocked(Date.now).mockReturnValue(NOW + SYNC_VALIDITY_MS - 1);
    await loadPage();
    expect(sentMethods()).toEqual(["POST"]);

    vi.mocked(Date.now).mockReturnValue(NOW + SYNC_VALIDITY_MS);
    await loadPage();
    expect(sentMethods()).toEqual(["POST", "POST"]);
  });

  it("sincroniza quando as linhas guardadas mudam", async () => {
    await loadPage();
    storePreferences({ ...preferences, lines: ["Azul"] });
    await loadPage();

    expect(sentMethods()).toEqual(["POST", "POST"]);
  });

  it("sincroniza quando o browser muda o endpoint", async () => {
    await loadPage();
    getSubscription.mockResolvedValue(pushSubscriptionStub("https://push.example/other"));
    await loadPage();

    expect(sentMethods()).toEqual(["POST", "POST"]);
  });

  it.each([
    ["JSON inválido", () => "{"],
    ["um formato desconhecido", () => JSON.stringify({ hash: 1, syncedAt: "ontem" })],
    ["uma data em falta", (hash: string) => JSON.stringify({ hash })],
    ["uma data no futuro", (hash: string) => JSON.stringify({ hash, syncedAt: NOW + 1 })],
  ])("sincroniza quando o registo tem %s", async (_reason, createRecord) => {
    await loadPage();
    storage.setItem(WEB_PUSH_SYNC_STORAGE_KEY, createRecord(storedSyncRecord().hash));
    await loadPage();

    expect(sentMethods()).toEqual(["POST", "POST"]);
    expect(storedSyncRecord().syncedAt).toBe(NOW);
  });

  it("um POST falhado não deixa registo e o carregamento seguinte repete-o", async () => {
    fetchRequest.mockResolvedValueOnce(new Response(null, { status: 502 }));
    await loadPage();
    expect(storage.getItem(WEB_PUSH_SYNC_STORAGE_KEY)).toBeNull();

    await loadPage();
    expect(sentMethods()).toEqual(["POST", "POST"]);
  });

  it("sincroniza sem mostrar erros quando não consegue ler, escrever ou apagar o registo", async () => {
    vi.stubGlobal("localStorage", storageWithBlockedSyncRecord());
    await loadPage();
    await loadPage();

    expect(sentMethods()).toEqual(["POST", "POST"]);
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("sincroniza sem mostrar erros quando o browser não calcula o hash", async () => {
    vi.stubGlobal("crypto", {});
    await loadPage();
    await loadPage();

    expect(sentMethods()).toEqual(["POST", "POST"]);
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("escolher uma linha sincroniza sempre e atualiza o registo", async () => {
    await loadPage();
    await clickAndWait("Alternar Azul");
    expect(sentMethods()).toEqual(["POST", "POST"]);

    await loadPage();
    expect(sentMethods()).toEqual(["POST", "POST"]);
  });

  it("uma alteração de linhas falhada apaga o registo anterior", async () => {
    await loadPage();
    fetchRequest.mockRejectedValueOnce(new Error("offline"));
    await clickAndWait("Alternar Azul");

    expect(storage.getItem(WEB_PUSH_SYNC_STORAGE_KEY)).toBeNull();
    expect(storage.getItem(WEB_PUSH_STORAGE_KEY)).toBe(JSON.stringify(preferences));
  });

  it("toggleLine devolve true quando a alteração fica guardada", async () => {
    await loadPage();
    fireEvent.click(screen.getByRole("button", { name: "Alternar Azul" }));

    await expectToggleResult(true);
    expect(storedLines()).toEqual(["Verde"]);
  });

  it("toggleLine devolve false quando a sincronização falha", async () => {
    await loadPage();
    fetchRequest.mockResolvedValueOnce(new Response(null, { status: 500 }));
    fireEvent.click(screen.getByRole("button", { name: "Alternar Azul" }));

    await expectToggleResult(false);
    expect(storedLines()).toEqual(preferences.lines);
  });

  it("toggleLine devolve false com as notificações desativadas, sem contactar o servidor", async () => {
    storePreferences({ ...preferences, enabled: false });
    await loadPage();
    fireEvent.click(screen.getByRole("button", { name: "Alternar Azul" }));

    await expectToggleResult(false);
    expect(storedLines()).toEqual(preferences.lines);
    expect(sentMethods()).toEqual([]);
  });

  it("ativar sincroniza mesmo com um registo recente e igual", async () => {
    await loadPage();
    storePreferences({ ...preferences, enabled: false });
    await loadPage();
    expect(sentMethods()).toEqual(["POST"]);

    await clickAndWait("Ativar");
    expect(sentMethods()).toEqual(["POST", "POST"]);

    await loadPage();
    expect(sentMethods()).toEqual(["POST", "POST"]);
  });

  it.each(["Desativar", "Remover"])("%s apaga o registo", async (buttonName) => {
    await loadPage();
    expect(storage.getItem(WEB_PUSH_SYNC_STORAGE_KEY)).not.toBeNull();
    await clickAndWait(buttonName);

    expect(storage.getItem(WEB_PUSH_SYNC_STORAGE_KEY)).toBeNull();
  });

  it("continua a detetar a permissão revogada com um registo recente", async () => {
    await loadPage();
    notificationApi.permission = "denied";
    await loadPage();

    expect(screen.getByRole("status").textContent).toContain("A permissão deixou de estar ativa");
    expect(storage.getItem(WEB_PUSH_SYNC_STORAGE_KEY)).toBeNull();
  });

  it("continua a detetar a subscrição em falta com um registo recente", async () => {
    await loadPage();
    getSubscription.mockResolvedValue(null);
    await loadPage();

    expect(sentMethods()).toEqual(["POST", "DELETE"]);
    expect(screen.getByRole("status").textContent).toContain("deixou de existir");
    expect(storage.getItem(WEB_PUSH_SYNC_STORAGE_KEY)).toBeNull();
  });
});

/** Cada carregamento completo da página monta o provider de novo e espera que os controlos fiquem livres. */
async function loadPage() {
  cleanup();
  render(<WebPushProvider network={lisbonNetwork}><WebPushControls /></WebPushProvider>);
  await waitUntilIdle();
}

async function clickAndWait(buttonName: string) {
  fireEvent.click(screen.getByRole("button", { name: buttonName }));
  await waitUntilIdle();
}

async function waitUntilIdle() {
  // A primeira pesquisa por role é lenta: dentro do `waitFor`, podia gastar sozinha o limite de espera.
  const controls = screen.getByRole("group");
  await waitFor(() => expect(controls.getAttribute("aria-busy")).toBe("false"));
}

async function expectToggleResult(isSaved: boolean) {
  await waitFor(() => expect(screen.getByTestId("toggle-result").textContent).toBe(String(isSaved)));
}

function WebPushControls() {
  const [toggleResult, setToggleResult] = useState<boolean | null>(null);
  const { busy, error, removeSubscription, setEnabled, toggleLine } = useWebPush();
  return (
    <div role="group" aria-busy={busy}>
      <p role="status">{error}</p>
      <button onClick={() => setEnabled(true)}>Ativar</button>
      <button onClick={() => setEnabled(false)}>Desativar</button>
      <p data-testid="toggle-result">{toggleResult === null ? "" : String(toggleResult)}</p>
      <button onClick={async () => setToggleResult(await toggleLine("Azul"))}>Alternar Azul</button>
      <button onClick={() => removeSubscription()}>Remover</button>
    </div>
  );
}

function storedLines() {
  return JSON.parse(storage.getItem(WEB_PUSH_STORAGE_KEY) ?? "null")?.lines;
}

function storePreferences(storedPreferences: StoredWebPushPreferences) {
  storage.setItem(WEB_PUSH_STORAGE_KEY, JSON.stringify(storedPreferences));
}

function storedSyncRecord() {
  return JSON.parse(storage.getItem(WEB_PUSH_SYNC_STORAGE_KEY) ?? "null");
}

function sentMethods() {
  return fetchRequest.mock.calls.map(([, request]) => request?.method);
}

/** Só a chave do registo falha, para as preferências continuarem a ser lidas. */
function storageWithBlockedSyncRecord() {
  function requireAllowedKey(key: string) {
    if (key === WEB_PUSH_SYNC_STORAGE_KEY) throw new Error("blocked");
  }

  return {
    getItem: (key: string) => { requireAllowedKey(key); return storage.getItem(key); },
    setItem: (key: string, storedText: string) => { requireAllowedKey(key); storage.setItem(key, storedText); },
    removeItem: (key: string) => { requireAllowedKey(key); storage.removeItem(key); },
  };
}

function pushSubscriptionStub(endpoint = ENDPOINT): PushSubscription {
  return {
    endpoint,
    expirationTime: null,
    options: { applicationServerKey: vapidKeyBytes.buffer, userVisibleOnly: true },
    toJSON: () => ({ endpoint, expirationTime: null, keys: { auth: "auth-key", p256dh: "p256dh-key" } }),
    unsubscribe: vi.fn(async () => true),
  } as unknown as PushSubscription;
}
