import { jsonResponse } from "@/server/http";

interface RateLimitEntry {
  count: number;
  expiresAt: number;
}

interface RateLimitResult {
  allowed: boolean;
  retryAfter: number;
}

const MAX_TRACKED_CLIENTS = 1_000;
const HEADER_NAME_PATTERN = /^[a-z0-9-]{1,64}$/i;
const rateLimitEntries = new Map<string, Map<string, RateLimitEntry>>();

export function consumeRequestLimit(
  scope: string,
  clientIdentifier: string,
  maximumRequests: number,
  windowMilliseconds: number,
  now = Date.now(),
): RateLimitResult {
  removeExpiredEntries(now);
  let clientEntries = rateLimitEntries.get(clientIdentifier);
  const currentEntry = clientEntries?.get(scope);

  if (!currentEntry) {
    if (!clientEntries && rateLimitEntries.size >= MAX_TRACKED_CLIENTS) {
      return { allowed: false, retryAfter: retryAfterForCapacity(now) };
    }
    if (!clientEntries) {
      clientEntries = new Map<string, RateLimitEntry>();
      rateLimitEntries.set(clientIdentifier, clientEntries);
    }
    clientEntries.set(scope, { count: 1, expiresAt: now + windowMilliseconds });
    return { allowed: true, retryAfter: 0 };
  }

  if (currentEntry.count >= maximumRequests) {
    return {
      allowed: false,
      retryAfter: Math.max(1, Math.ceil((currentEntry.expiresAt - now) / 1_000)),
    };
  }

  currentEntry.count += 1;
  return { allowed: true, retryAfter: 0 };
}

export function rateLimitedResponse(retryAfter: number, error: string, message: string): Response {
  return jsonResponse(
    { error, message },
    { status: 429, headers: { "Retry-After": String(retryAfter) } },
  );
}

export function requestClientIdentifier(request: Request): string {
  const clientIpHeader = process.env.VERCEL
    ? "x-vercel-forwarded-for"
    : trustedClientIpHeader();

  if (!clientIpHeader) {
    return "unknown";
  }

  return request.headers.get(clientIpHeader)?.split(",")[0].trim()
    || "unknown";
}

function trustedClientIpHeader(): string | null {
  const configuredHeader = process.env.RATE_LIMIT_TRUSTED_IP_HEADER?.trim();
  if (!configuredHeader || !HEADER_NAME_PATTERN.test(configuredHeader)) {
    return null;
  }
  return configuredHeader.toLowerCase();
}

export function validateSameOriginRequest(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin && process.env.NODE_ENV !== "production") {
    return;
  }

  let originHost = "";
  try {
    originHost = origin ? new URL(origin).host : "";
  } catch {
    originHost = "";
  }

  if (!originHost || originHost !== new URL(request.url).host) {
    throw Object.assign(new Error("Origem do pedido inválida."), { status: 403 });
  }
}

function removeExpiredEntries(now: number) {
  for (const [clientIdentifier, clientEntries] of rateLimitEntries) {
    for (const [scope, entry] of clientEntries) {
      if (entry.expiresAt <= now) {
        clientEntries.delete(scope);
      }
    }
    if (clientEntries.size === 0) {
      rateLimitEntries.delete(clientIdentifier);
    }
  }
}

function retryAfterForCapacity(now: number): number {
  let earliestExpiry = Number.POSITIVE_INFINITY;
  for (const clientEntries of rateLimitEntries.values()) {
    for (const entry of clientEntries.values()) {
      earliestExpiry = Math.min(earliestExpiry, entry.expiresAt);
    }
  }

  return Number.isFinite(earliestExpiry)
    ? Math.max(1, Math.ceil((earliestExpiry - now) / 1_000))
    : 1;
}
