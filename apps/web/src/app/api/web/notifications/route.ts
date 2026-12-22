import {
  parseWebPushNotificationPreferences,
  parseWebPushSubscriptionRemoval,
} from "@/server/features/web-push/web-push.mapper";
import {
  removeWebPushNotificationSubscription,
  saveWebPushNotificationPreferences,
} from "@/server/features/web-push/web-push.service";
import { errorResponse, jsonResponse, requestJsonRecord } from "@/server/http";
import {
  consumeRequestLimit,
  rateLimitedResponse,
  requestClientIdentifier,
  validateSameOriginRequest,
} from "@/server/request-rate-limit";

export const runtime = "nodejs";

const MAXIMUM_REQUEST_BYTES = 8_192;
const REQUESTS_PER_MINUTE = 20;
const RATE_LIMIT_WINDOW_MS = 60_000;

export async function POST(request: Request): Promise<Response> {
  return handleWebPushRequest(request, async (requestBody) => {
    const preferences = parseWebPushNotificationPreferences(requestBody);
    await saveWebPushNotificationPreferences(preferences);
  });
}

export async function DELETE(request: Request): Promise<Response> {
  return handleWebPushRequest(request, async (requestBody) => {
    const { installationId } = parseWebPushSubscriptionRemoval(requestBody);
    await removeWebPushNotificationSubscription(installationId);
  });
}

async function handleWebPushRequest(
  request: Request,
  operation: (requestBody: Record<string, unknown>) => Promise<void>,
): Promise<Response> {
  try {
    validateSameOriginRequest(request);
    const rateLimit = consumeRequestLimit(
      "web-push-notifications",
      requestClientIdentifier(request),
      REQUESTS_PER_MINUTE,
      RATE_LIMIT_WINDOW_MS,
    );
    if (!rateLimit.allowed) {
      return rateLimitedResponse(
        rateLimit.retryAfter,
        "web_push_rate_limited",
        "Foram efetuadas demasiadas alterações. Tenta novamente dentro de instantes.",
      );
    }

    const requestBody = await requestJsonRecord(request, { maximumBytes: MAXIMUM_REQUEST_BYTES });
    await operation(requestBody);
    return jsonResponse({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
