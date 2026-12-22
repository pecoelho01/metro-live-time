import { autocompleteGooglePlaces, validatePlacesNetwork } from "@/server/features/places/places.service";
import { errorResponse, jsonResponse, requestJsonRecord, requestStringField } from "@/server/http";
import {
  consumeRequestLimit,
  rateLimitedResponse,
  requestClientIdentifier,
  validateSameOriginRequest,
} from "@/server/request-rate-limit";

export const runtime = "nodejs";

const REQUESTS_PER_MINUTE = 24;
const RATE_LIMIT_WINDOW_MS = 60_000;

export async function POST(request: Request): Promise<Response> {
  try {
    validateSameOriginRequest(request);
    const rateLimit = consumeRequestLimit(
      "places-autocomplete",
      requestClientIdentifier(request),
      REQUESTS_PER_MINUTE,
      RATE_LIMIT_WINDOW_MS,
    );
    if (!rateLimit.allowed) {
      return rateLimitedResponse(
        rateLimit.retryAfter,
        "places_rate_limited",
        "Foram efetuadas demasiadas pesquisas. Tenta novamente dentro de instantes.",
      );
    }

    const body = await requestJsonRecord(request);
    const network = validatePlacesNetwork(body.network);
    const predictions = await autocompleteGooglePlaces(
      requestStringField(body, "query"),
      requestStringField(body, "sessionToken"),
      network,
    );

    return jsonResponse(predictions);
  } catch (error) {
    return errorResponse(error);
  }
}
