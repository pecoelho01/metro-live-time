import { describe, expect, it, vi } from "vitest";
import {
  parseWebPushNotificationPreferences,
  parseWebPushSubscriptionRemoval,
} from "@/server/features/web-push/web-push.mapper";
import {
  removeWebPushNotificationSubscription,
  saveWebPushNotificationPreferences,
} from "@/server/features/web-push/web-push.service";

const installationId = "web-123e4567-e89b-42d3-a456-426614174000";
const PUBLIC_KEY = "BJxIebjoqe-gQB7z0G2teteLzWPoGW7s_oE6v7rJPlVMJIgFfAhO9kQDjkEn6POoWHaWoP7l-NklRYugmfdlwZI";
const AUTH_SECRET = "dK_uvhhIMt5wp8j_M2GkRQ";

describe("validação de preferências Web Push", () => {
  it("aceita uma subscrição de Lisboa e elimina linhas duplicadas", () => {
    expect(parseWebPushNotificationPreferences(validPreferences({
      lines: ["Azul", "Azul", "Verde"],
    }))).toMatchObject({ installationId, network: "lisboa", lines: ["Azul", "Verde"] });
  });

  it.each([
    "https://fcm.googleapis.com/fcm/send/chrome-token",
    "https://fcm.googleapis.com/wp/chromium-token",
    "https://updates.push.services.mozilla.com/wpush/v2/firefox-token",
    "https://push.services.mozilla.com/wpush/firefox-token",
    "https://web.push.apple.com/safari-token",
    "https://wns2-lis1p.notify.windows.com/w/?token=edge-token",
  ])("aceita o serviço Push suportado %s", (endpoint) => {
    expect(parseWebPushNotificationPreferences(validPreferences({
      subscription: subscription({ endpoint }),
    })).subscription.endpoint).toBe(endpoint);
  });

  it.each([
    ["rede desconhecida", { network: "madrid" }, "unsupported_notification_network"],
    ["Porto sem estado real", { network: "porto", lines: ["A"] }, "unsupported_notification_network"],
    ["linha inválida", { lines: ["Roxa"] }, "invalid_notification_lines"],
    ["demasiadas linhas", { lines: ["Azul", "Amarela", "Verde", "Vermelha", "Roxa"] }, "invalid_notification_lines"],
  ])("rejeita %s", (_label, changes, expectedError) => {
    expect(() => parseWebPushNotificationPreferences(validPreferences(changes)))
      .toThrow(expect.objectContaining({
        payload: expect.objectContaining({ error: expectedError }),
      }));
  });

  it.each([
    ["endpoint HTTP", { subscription: subscription({ endpoint: "http://push.example/id" }) }],
    ["endpoint com credenciais", { subscription: subscription({ endpoint: "https://user:pass@push.example/id" }) }],
    ["endpoint HTTPS arbitrário", { subscription: subscription({ endpoint: "https://attacker.example/push" }) }],
    ["subdomínio FCM forjado", { subscription: subscription({ endpoint: "https://fcm.googleapis.com.attacker.example/fcm/send/id" }) }],
    ["caminho FCM inesperado", { subscription: subscription({ endpoint: "https://fcm.googleapis.com/redirect/id" }) }],
    ["WNS com parâmetros adicionais", { subscription: subscription({ endpoint: "https://lis1p.notify.windows.com/w/?token=id&redirect=1" }) }],
    ["p256dh curto", { subscription: subscription({ keys: { auth: AUTH_SECRET, p256dh: "short" } }) }],
    ["p256dh fora da curva", { subscription: subscription({ keys: { auth: AUTH_SECRET, p256dh: "BJxIebjoqe-gQB7z0G2teteLzWPoGW7s_oE6v7rJPlVMJIgFfAhO9kQDjkEn6POoWHaWoP7l-NklRYugmfdlwZM" } }) }],
    ["p256dh comprimido", { subscription: subscription({ keys: { auth: AUTH_SECRET, p256dh: "ApxIebjoqe-gQB7z0G2teteLzWPoGW7s_oE6v7rJPlVM".padEnd(64, "A") } }) }],
    ["auth com menos de 16 bytes", { subscription: subscription({ keys: { auth: "a".repeat(20), p256dh: PUBLIC_KEY } }) }],
    ["auth com mais de 16 bytes", { subscription: subscription({ keys: { auth: "a".repeat(24), p256dh: PUBLIC_KEY } }) }],
    ["payload inesperado", { unexpected: true }],
    ["identificador inválido", { installationId: "browser" }],
  ])("rejeita %s", (_label, changes) => {
    expect(() => parseWebPushNotificationPreferences(validPreferences(changes)))
      .toThrow("preferências Web Push são inválidas");
  });

  it("valida estritamente pedidos de remoção", () => {
    expect(parseWebPushSubscriptionRemoval({ installationId })).toEqual({ installationId });
    expect(() => parseWebPushSubscriptionRemoval({ installationId, endpoint: "secret" }))
      .toThrow("preferências Web Push são inválidas");
  });
});

describe("persistência server-only de Web Push", () => {
  it("envia a subscrição apenas para o RPC protegido", async () => {
    const request = vi.fn().mockResolvedValue({ ok: true, status: 200, text: "" });
    const preferences = parseWebPushNotificationPreferences(validPreferences());

    await saveWebPushNotificationPreferences(preferences, {
      environment: {
        NODE_ENV: "test",
        SUPABASE_URL: "https://project.supabase.co/",
        SUPABASE_SECRET_KEY: "server-secret",
      },
      request,
    });

    expect(request).toHaveBeenCalledWith(
      "https://project.supabase.co/rest/v1/rpc/set_web_push_notification_preferences",
      expect.objectContaining({ method: "POST", timeout: 10_000 }),
    );
    const requestOptions = request.mock.calls[0][1];
    expect(JSON.parse(requestOptions.body)).toMatchObject({
      notification_installation_id: installationId,
      notification_endpoint: "https://fcm.googleapis.com/fcm/send/subscription-token",
      notification_lines: ["Azul"],
    });
  });

  it("remove apenas pelo identificador anónimo", async () => {
    const request = vi.fn().mockResolvedValue({ ok: true, status: 200, text: "" });
    await removeWebPushNotificationSubscription(installationId, {
      environment: {
        NODE_ENV: "test",
        SUPABASE_URL: "https://project.supabase.co",
        SUPABASE_SECRET_KEY: "server-secret",
      },
      request,
    });

    const requestOptions = request.mock.calls[0][1];
    expect(JSON.parse(requestOptions.body)).toEqual({
      notification_installation_id: installationId,
    });
  });

  it("responde 503 missing_web_push_config sem contactar o Supabase quando falta configuração", async () => {
    const request = vi.fn();

    await expect(saveWebPushNotificationPreferences(
      parseWebPushNotificationPreferences(validPreferences()),
      { environment: { NODE_ENV: "test" }, request },
    )).rejects.toMatchObject({
      status: 503,
      payload: {
        error: "missing_web_push_config",
        message: "O serviço de notificações ainda não está configurado.",
      },
    });
    expect(request).not.toHaveBeenCalled();
  });

  it("não expõe detalhes upstream quando o RPC falha", async () => {
    await expect(saveWebPushNotificationPreferences(
      parseWebPushNotificationPreferences(validPreferences()),
      {
        environment: {
          NODE_ENV: "test",
          SUPABASE_URL: "https://project.supabase.co",
          SUPABASE_SECRET_KEY: "server-secret",
        },
        request: vi.fn().mockResolvedValue({ ok: false, status: 500, text: "endpoint secret" }),
      },
    )).rejects.toMatchObject({
      status: 502,
      payload: { error: "web_push_preferences_unavailable" },
    });
  });
});

function validPreferences(changes: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    installationId,
    enabled: true,
    network: "lisboa",
    lines: ["Azul"],
    subscription: subscription(),
    ...changes,
  };
}

function subscription(changes: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    endpoint: "https://fcm.googleapis.com/fcm/send/subscription-token",
    expirationTime: null,
    keys: { auth: AUTH_SECRET, p256dh: PUBLIC_KEY },
    ...changes,
  };
}
