import { beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE, POST } from "@/app/api/web/notifications/route";
import { consumeRequestLimit } from "@/server/request-rate-limit";
import {
  removeWebPushNotificationSubscription,
  saveWebPushNotificationPreferences,
} from "@/server/features/web-push/web-push.service";

vi.mock("@/server/request-rate-limit", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/request-rate-limit")>();
  return { ...actual, consumeRequestLimit: vi.fn() };
});

vi.mock("@/server/features/web-push/web-push.service", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/features/web-push/web-push.service")>();
  return {
    ...actual,
    removeWebPushNotificationSubscription: vi.fn(),
    saveWebPushNotificationPreferences: vi.fn(),
  };
});

const consumeRequestLimitMock = vi.mocked(consumeRequestLimit);
const removeSubscriptionMock = vi.mocked(removeWebPushNotificationSubscription);
const savePreferencesMock = vi.mocked(saveWebPushNotificationPreferences);
const installationId = "web-123e4567-e89b-42d3-a456-426614174000";
const PUBLIC_KEY = "BJxIebjoqe-gQB7z0G2teteLzWPoGW7s_oE6v7rJPlVMJIgFfAhO9kQDjkEn6POoWHaWoP7l-NklRYugmfdlwZI";
const AUTH_SECRET = "dK_uvhhIMt5wp8j_M2GkRQ";

describe("Route Handlers Web Push", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    consumeRequestLimitMock.mockReturnValue({ allowed: true, retryAfter: 0 });
  });

  it("regista preferências válidas", async () => {
    const response = await POST(webPushRequest("POST", validRequestBody()));
    expect(response.status).toBe(200);
    expect(savePreferencesMock).toHaveBeenCalledOnce();
    await expect(response.json()).resolves.toEqual({ ok: true });
  });

  it("remove uma subscrição sem devolver o endpoint", async () => {
    const response = await DELETE(webPushRequest("DELETE", { installationId }));
    expect(response.status).toBe(200);
    expect(removeSubscriptionMock).toHaveBeenCalledWith(installationId);
    await expect(response.json()).resolves.toEqual({ ok: true });
  });

  it("aplica rate limiting aos dois métodos", async () => {
    consumeRequestLimitMock.mockReturnValue({ allowed: false, retryAfter: 31 });

    for (const [handler, method] of [[POST, "POST"], [DELETE, "DELETE"]] as const) {
      const response = await handler(webPushRequest(method, {}));
      expect(response.status).toBe(429);
      expect(response.headers.get("Retry-After")).toBe("31");
    }
    expect(savePreferencesMock).not.toHaveBeenCalled();
    expect(removeSubscriptionMock).not.toHaveBeenCalled();
  });

  it.each([
    ["fora da curva", { auth: AUTH_SECRET, p256dh: "BJxIebjoqe-gQB7z0G2teteLzWPoGW7s_oE6v7rJPlVMJIgFfAhO9kQDjkEn6POoWHaWoP7l-NklRYugmfdlwZM" }],
    ["comprimida", { auth: AUTH_SECRET, p256dh: "ApxIebjoqe-gQB7z0G2teteLzWPoGW7s_oE6v7rJPlVM".padEnd(64, "A") }],
    ["com auth de tamanho errado", { auth: "a".repeat(24), p256dh: PUBLIC_KEY }],
  ])("rejeita uma chave %s", async (_description, keys) => {
    const body = validRequestBody();
    const response = await POST(webPushRequest("POST", { ...body, subscription: { ...body.subscription, keys } }));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ error: "invalid_web_push_preferences" });
    expect(savePreferencesMock).not.toHaveBeenCalled();
  });

  it("rejeita origens externas", async () => {
    const response = await POST(webPushRequest("POST", validRequestBody(), {
      origin: "https://attacker.example",
    }));
    expect(response.status).toBe(403);
    expect(savePreferencesMock).not.toHaveBeenCalled();
  });

  it("rejeita payloads malformados", async () => {
    const response = await POST(new Request("https://metrolivetime.pt/api/web/notifications", {
      method: "POST",
      headers: { origin: "https://metrolivetime.pt" },
      body: "{",
    }));
    expect(response.status).toBe(400);
    expect(savePreferencesMock).not.toHaveBeenCalled();
  });

  it("rejeita payloads demasiado grandes", async () => {
    const response = await POST(webPushRequest("POST", {
      ...validRequestBody(),
      padding: "x".repeat(9_000),
    }));
    expect(response.status).toBe(413);
    await expect(response.json()).resolves.toMatchObject({ error: "request_too_large" });
    expect(savePreferencesMock).not.toHaveBeenCalled();
  });
});

function webPushRequest(
  method: string,
  body: Record<string, unknown>,
  headers: Record<string, string> = {},
): Request {
  return new Request("https://metrolivetime.pt/api/web/notifications", {
    method,
    headers: { "content-type": "application/json", origin: "https://metrolivetime.pt",...headers },
    body: JSON.stringify(body),
  });
}

function validRequestBody() {
  return {
    installationId,
    enabled: true,
    network: "lisboa",
    lines: ["Azul"],
    subscription: {
      endpoint: "https://fcm.googleapis.com/fcm/send/subscription-token",
      expirationTime: null,
      keys: { auth: AUTH_SECRET, p256dh: PUBLIC_KEY },
    },
  };
}
