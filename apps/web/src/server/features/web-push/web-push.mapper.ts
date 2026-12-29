import { createPublicKey } from "node:crypto";
import { getNetworkBySlug } from "@/app/lib/metro/config";
import type { WebPushNotificationPreferences } from "@/server/features/web-push/web-push.types";
import { asRecord, createHttpError } from "@/server/http";

const INSTALLATION_ID_PATTERN = /^web-[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SUBSCRIPTION_KEY_PATTERN = /^[A-Za-z0-9_-]+$/;
const MAXIMUM_ENDPOINT_LENGTH = 2_048;
const MAXIMUM_KEY_LENGTH = 180;
const AUTH_SECRET_BYTES = 16;
const PUBLIC_KEY_BYTES = 65;

export function parseWebPushNotificationPreferences(
  requestBody: Record<string, unknown>,
): WebPushNotificationPreferences {
  requireOnlyKeys(requestBody, ["installationId", "enabled", "network", "lines", "subscription"]);
  const { installationId, enabled, network, lines, subscription } = requestBody;
  if (
    typeof installationId !== "string"
    || !INSTALLATION_ID_PATTERN.test(installationId)
    || typeof enabled !== "boolean"
    || typeof network !== "string"
    || !Array.isArray(lines)
  ) {
    throw invalidPreferencesError();
  }

  const networkConfig = getNetworkBySlug(network);
  if (!networkConfig || networkConfig.dataMode !== "live") {
    throw createHttpError("Esta rede não suporta alertas de estado em tempo real.", 400, {
      error: "unsupported_notification_network",
      message: "Esta rede não suporta alertas de estado em tempo real.",
    });
  }
  const selectedLines = lines.filter(
    (line): line is string => typeof line === "string" && networkConfig.statusLines.includes(line),
  );
  if (lines.length > networkConfig.statusLines.length || selectedLines.length !== lines.length) {
    throw createHttpError("A seleção de linhas é inválida.", 400, {
      error: "invalid_notification_lines",
      message: "A seleção de linhas é inválida.",
    });
  }

  const parsedSubscription = parseSubscription(subscription);
  return {
    installationId,
    enabled,
    network: networkConfig.slug,
    lines: [...new Set(selectedLines)],
    subscription: parsedSubscription,
  };
}

export function parseWebPushSubscriptionRemoval(
  requestBody: Record<string, unknown>,
): { installationId: string } {
  requireOnlyKeys(requestBody, ["installationId"]);
  const installationId = requestBody.installationId;
  if (typeof installationId !== "string" || !INSTALLATION_ID_PATTERN.test(installationId)) {
    throw invalidPreferencesError();
  }
  return { installationId };
}

function parseSubscription(subscription: unknown): WebPushNotificationPreferences["subscription"] {
  const subscriptionRecord = asRecord(subscription);
  if (!subscriptionRecord) {
    throw invalidPreferencesError();
  }
  requireOnlyKeys(subscriptionRecord, ["endpoint", "expirationTime", "keys"]);

  const { endpoint, expirationTime, keys } = subscriptionRecord;
  if (
    typeof endpoint !== "string"
    || endpoint.length < 12
    || endpoint.length > MAXIMUM_ENDPOINT_LENGTH
    || (expirationTime !== null && (
      typeof expirationTime !== "number"
      || !Number.isFinite(expirationTime)
      || expirationTime < 0
      || expirationTime > 8_640_000_000_000_000
    ))
  ) {
    throw invalidPreferencesError();
  }

  let endpointUrl: URL;
  try {
    endpointUrl = new URL(endpoint);
  } catch {
    throw invalidPreferencesError();
  }
  if (!isSupportedPushServiceEndpoint(endpointUrl)) {
    throw invalidPreferencesError();
  }

  const keyRecord = asRecord(keys);
  if (!keyRecord) {
    throw invalidPreferencesError();
  }
  requireOnlyKeys(keyRecord, ["auth", "p256dh"]);
  const { auth, p256dh } = keyRecord;
  if (
    !isSubscriptionKey(auth, 16)
    || !isSubscriptionKey(p256dh, 64)
    || Buffer.from(auth, "base64url").length !== AUTH_SECRET_BYTES
    || !isP256PublicKey(p256dh)
  ) {
    throw invalidPreferencesError();
  }

  return { endpoint: endpointUrl.toString(), expirationTime, keys: { auth, p256dh } };
}

export function isSupportedPushServiceEndpoint(endpoint: URL): boolean {
  const hostname = endpoint.hostname.toLowerCase();
  if (
    endpoint.protocol !== "https:"
    || endpoint.username
    || endpoint.password
    || endpoint.hash
    || (endpoint.port && endpoint.port !== "443")
  ) {
    return false;
  }

  if (hostname === "fcm.googleapis.com") {
    return !endpoint.search && (
      hasPathToken(endpoint.pathname, "/fcm/send/")
      || hasPathToken(endpoint.pathname, "/wp/")
    );
  }
  if (
    hostname === "push.services.mozilla.com"
    || hostname === "updates.push.services.mozilla.com"
  ) {
    return !endpoint.search && hasPathToken(endpoint.pathname, "/wpush/");
  }
  if (hostname === "web.push.apple.com") {
    return !endpoint.search && endpoint.pathname.length > 1;
  }
  if (/^[a-z0-9-]+\.notify\.windows\.com$/.test(hostname)) {
    const searchParameters = [...endpoint.searchParams];
    return endpoint.pathname === "/w/"
      && searchParameters.length === 1
      && searchParameters[0][0] === "token"
      && searchParameters[0][1].length > 0;
  }
  return false;
}

function hasPathToken(pathname: string, prefix: string): boolean {
  return pathname.startsWith(prefix) && pathname.length > prefix.length;
}

function isSubscriptionKey(key: unknown, minimumLength: number): key is string {
  return typeof key === "string"
    && key.length >= minimumLength
    && key.length <= MAXIMUM_KEY_LENGTH
    && SUBSCRIPTION_KEY_PATTERN.test(key);
}

/** Aceita apenas um ponto não comprimido que pertença à curva P-256. */
function isP256PublicKey(key: string): boolean {
  const point = Buffer.from(key, "base64url");
  if (point.length !== PUBLIC_KEY_BYTES || point[0] !== 4) return false;

  const x = point.subarray(1, 33).toString("base64url");
  const y = point.subarray(33).toString("base64url");
  try {
    createPublicKey({ key: { kty: "EC", crv: "P-256", x, y }, format: "jwk" });
    return true;
  } catch {
    return false;
  }
}

function requireOnlyKeys(record: Record<string, unknown>, allowedKeys: string[]): void {
  if (Object.keys(record).some((key) => !allowedKeys.includes(key))) {
    throw invalidPreferencesError();
  }
}

function invalidPreferencesError() {
  return createHttpError("As preferências Web Push são inválidas.", 400, {
    error: "invalid_web_push_preferences",
    message: "As preferências Web Push são inválidas.",
  });
}
