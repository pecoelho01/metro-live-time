import { getGooglePlaceDetails, validatePlacesNetwork } from "@/server/features/places/places.service";
import { errorResponse, jsonResponse, requestJsonRecord, requestStringField } from "@/server/http";
import {
  consumeRequestLimit,
  rateLimitedResponse,
  requestClientIdentifier,
  validateSameOriginRequest,
} from "@/server/request-rate-limit";

export const runtime = "nodejs";

const REQUESTS_PER_MINUTE = 10;
const RATE_LIMIT_WINDOW_MS = 60_000;

export async function POST(request: Request): Promise<Response> {
  try {
    validateSameOriginRequest(request);
    const rateLimit = consumeRequestLimit(
      "places-details",
      requestClientIdentifier(request),
      REQUESTS_PER_MINUTE,
      RATE_LIMIT_WINDOW_MS,
    );
    if (!rateLimit.allowed) {
      return rateLimitedResponse(
        rateLimit.retryAfter,
        "places_rate_limited",
        "Foram confirmados demasiados destinos. Tenta novamente dentro de instantes.",
      );
    }

    const body = await requestJsonRecord(request);
    const network = validatePlacesNetwork(body.network);
    const place = await getGooglePlaceDetails(
      requestStringField(body, "placeId"),
      requestStringField(body, "sessionToken"),
      network,
    );

    return jsonResponse(place);
  } catch (error) {
    return errorResponse(error);
  }
}
