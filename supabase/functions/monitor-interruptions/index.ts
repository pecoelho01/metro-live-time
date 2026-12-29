import {
  dispatchPendingWebPushNotifications,
  type ClaimedWebPushEvent,
  type WebPushDeliveryResult,
} from "./web-push-dispatch.ts";
import { sendWebPushBatch } from "./web-push-sender.ts";

const LINE_STATUS_URL = "https://app.metrolisboa.pt/status/getLinhas.php";
const NOTIFICATION_LEASE_SECONDS = 300;
const LINES = [
  ["Azul", "azul"],
  ["Amarela", "amarela"],
  ["Verde", "verde"],
  ["Vermelha", "vermelha"],
] as const;

function normalizeText(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

function isInterrupted(value: string) {
  return /interromp|interrup|suspend|parad|sem circul|encerr|fora de servico/.test(normalizeText(value));
}

function secretKey() {
  const legacyKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacyKey) return legacyKey;

  const secretKeys = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (secretKeys) {
    const parsed = JSON.parse(secretKeys);
    if (parsed.default) return String(parsed.default);
  }

  throw new Error("Supabase server key is unavailable");
}

Deno.serve(async (request) => {
  if (request.method !== "POST" && request.method !== "GET") {
    return Response.json({ error: "method_not_allowed" }, { status: 405 });
  }

  const cronSecret = Deno.env.get("CRON_SECRET");
  const suppliedSecret = request.headers.get("x-cron-secret");
  if (!cronSecret || !suppliedSecret || suppliedSecret !== cronSecret) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }

  try {
    const statusResponse = await fetch(LINE_STATUS_URL, {
      headers: { accept: "application/json", "user-agent": "MetroLiveTime/1.0" },
      signal: AbortSignal.timeout(12_000),
    });
    if (!statusResponse.ok) throw new Error(`Metro status HTTP ${statusResponse.status}`);

    const payload = await statusResponse.json();
    const status = payload?.resposta;
    if (!status || typeof status !== "object") throw new Error("Metro status payload is invalid");

    const snapshot = LINES.map(([line, key]) => {
      const value = String(status[key] || "").trim();
      if (!value) throw new Error(`Missing status for ${line}`);
      return { line, status: value, interrupted: isInterrupted(value) };
    });

    const observedAt = new Date().toISOString();
    await callDatabaseRpc("record_metro_line_snapshot", {
      snapshot: snapshot.map(({ line, status, interrupted }) => ({ line, status, interrupted })),
      observed_at: observedAt,
    });
    if (webPushConfigured()) {
      const { failures, systemErrors } = await dispatchPendingWebPushNotifications({
        claimEvent: claimWebPushNotificationEvent,
        createClaimToken: () => crypto.randomUUID(),
        recordResult: recordWebPushNotificationDeliveryResult,
        sendBatch: sendWebPushBatch,
      });
      if (Object.keys(failures).length > 0) console.warn("Web push delivery failures", failures);
      if (systemErrors.length > 0) {
        console.error("Web push dispatch errors", systemErrors);
        return Response.json({ error: "monitor_failed" }, { status: 502 });
      }
    }

    return Response.json({ ok: true, observedAt, lines: snapshot });
  } catch (error) {
    console.error("Interruption monitor failed", safeErrorMessage(error));
    return Response.json({ error: "monitor_failed" }, { status: 502 });
  }
});

async function claimWebPushNotificationEvent(
  claimToken: string,
): Promise<ClaimedWebPushEvent | null> {
  const claimedEvents = await callDatabaseRpc<ClaimedWebPushEvent[]>(
    "claim_web_push_notification_event",
    {
      notification_claim_token: claimToken,
      notification_lease_seconds: NOTIFICATION_LEASE_SECONDS,
    },
  );
  if (!Array.isArray(claimedEvents) || claimedEvents.length > 1) {
    throw new Error("Claimed web push notification response is invalid");
  }
  return claimedEvents[0] ?? null;
}

async function recordWebPushNotificationDeliveryResult(
  notificationId: number,
  claimToken: string,
  deliveryResult: WebPushDeliveryResult,
): Promise<void> {
  await callDatabaseRpc("record_web_push_notification_delivery_result", {
    notification_id: notificationId,
    notification_claim_token: claimToken,
    notification_successful_installation_ids: deliveryResult.successfulInstallationIds,
    notification_invalid_installation_ids: deliveryResult.invalidInstallationIds,
    notification_temporary_installation_ids: deliveryResult.temporaryInstallationIds,
    notification_error: deliveryResult.error,
    notification_rejected_installation_ids: deliveryResult.rejectedInstallationIds,
  });
}

function webPushConfigured(): boolean {
  return Boolean(
    Deno.env.get("WEB_PUSH_VAPID_PUBLIC_KEY")
    && Deno.env.get("WEB_PUSH_VAPID_PRIVATE_KEY")
    && Deno.env.get("WEB_PUSH_VAPID_SUBJECT"),
  );
}

async function callDatabaseRpc<ResponsePayload = unknown>(
  rpcName: string,
  body: Record<string, unknown>,
): Promise<ResponsePayload> {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  if (!supabaseUrl) throw new Error("SUPABASE_URL is unavailable");
  const key = secretKey();
  const response = await fetch(`${supabaseUrl}/rest/v1/rpc/${rpcName}`, {
    method: "POST",
    headers: {
      accept: "application/json",
      apikey: key,
      authorization: `Bearer ${key}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(12_000),
  });

  const responseText = await response.text();
  if (!response.ok) {
    throw new Error(`Database RPC ${rpcName} failed with HTTP ${response.status}`);
  }
  if (!responseText) return undefined as ResponsePayload;

  try {
    return JSON.parse(responseText) as ResponsePayload;
  } catch {
    throw new Error(`Database RPC ${rpcName} returned invalid JSON`);
  }
}

function safeErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message.slice(0, 500) : "Unknown error";
}
