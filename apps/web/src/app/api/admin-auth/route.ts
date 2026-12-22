import {
  adminConfiguration,
  authenticatePin,
  clearFailedAttempts,
  clearSessionCookie,
  clientAttemptState,
  configurationError,
  createSessionCookie,
  hasValidSession,
  recordFailedAttempt,
} from "@/server/features/admin/admin-auth.service";
import { createHttpError, errorResponse, jsonResponse } from "@/server/http";

export const runtime = "nodejs";

export async function GET(request: Request): Promise<Response> {
  try {
    const configuration = adminConfiguration();
    if (!configuration.configured) throw configurationError();
    return jsonResponse({ authenticated: hasValidSession(request, configuration) });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const configuration = adminConfiguration();
    if (!configuration.configured) throw configurationError();

    const attempt = clientAttemptState(request);
    if (attempt.retryAfter) {
      return jsonResponse(
        { error: "too_many_attempts", retryAfter: attempt.retryAfter },
        { status: 429, headers: { "Retry-After": String(attempt.retryAfter) } },
      );
    }

    let body: { pin?: unknown };
    try {
      body = await request.json() as { pin?: unknown };
    } catch {
      throw createHttpError("Pedido JSON inválido.", 400);
    }

    if (!authenticatePin(body.pin, configuration)) {
      const failed = recordFailedAttempt(request);
      return jsonResponse(
        {
          error: "invalid_pin",
          remainingAttempts: failed.remaining,
          retryAfter: failed.retryAfter,
        },
        {
          status: 401,
          headers: failed.retryAfter ? { "Retry-After": String(failed.retryAfter) } : {},
        },
      );
    }

    clearFailedAttempts(request);
    return jsonResponse(
      { authenticated: true },
      { headers: { "Set-Cookie": createSessionCookie(configuration) } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}

export async function DELETE(): Promise<Response> {
  return jsonResponse(
    { authenticated: false },
    { headers: { "Set-Cookie": clearSessionCookie() } },
  );
}
