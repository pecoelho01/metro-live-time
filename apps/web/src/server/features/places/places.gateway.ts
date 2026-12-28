import { getNetworkById } from "@/app/lib/metro/config";
import type { NetworkId } from "@/app/lib/metro/types";
import { createHttpError, fetchJson, readHttpError } from "@/server/http";

const GOOGLE_PLACES_AUTOCOMPLETE_URL =
  "https://places.googleapis.com/v1/places:autocomplete";
const GOOGLE_PLACES_DETAILS_URL = "https://places.googleapis.com/v1/places";
const AUTOCOMPLETE_TIMEOUT_MS = 5_000;
const DETAILS_TIMEOUT_MS = 5_000;

interface AutocompleteSuggestionsRequest {
  apiKey: string;
  query: string;
  sessionToken: string;
  network: NetworkId;
}

interface PlaceDetailsRequest {
  apiKey: string;
  placeId: string;
  sessionToken: string;
}

export function fetchAutocompleteSuggestions({
  apiKey,
  query,
  sessionToken,
  network,
}: AutocompleteSuggestionsRequest): Promise<unknown> {
  return requestGooglePlacesJson(
    GOOGLE_PLACES_AUTOCOMPLETE_URL,
    {
      method: "POST",
      timeout: AUTOCOMPLETE_TIMEOUT_MS,
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        "x-goog-api-key": apiKey,
        "x-goog-fieldmask": [
          "suggestions.placePrediction.placeId",
          "suggestions.placePrediction.structuredFormat.mainText.text",
          "suggestions.placePrediction.structuredFormat.secondaryText.text",
          "suggestions.placePrediction.types",
        ].join(","),
      },
      body: JSON.stringify({
        input: query,
        includedRegionCodes: ["pt"],
        languageCode: "pt-PT",
        regionCode: "PT",
        sessionToken,
        locationRestriction: { rectangle: getNetworkById(network).destinationSearchBounds },
      }),
    },
  );
}

export function fetchPlaceDetails({
  apiKey,
  placeId,
  sessionToken,
}: PlaceDetailsRequest): Promise<unknown> {
  const url = new URL(`${GOOGLE_PLACES_DETAILS_URL}/${encodeURIComponent(placeId)}`);
  url.searchParams.set("languageCode", "pt-PT");
  url.searchParams.set("regionCode", "PT");
  url.searchParams.set("sessionToken", sessionToken);

  return requestGooglePlacesJson(url, {
    timeout: DETAILS_TIMEOUT_MS,
    headers: {
      accept: "application/json",
      "x-goog-api-key": apiKey,
      "x-goog-fieldmask": "id,formattedAddress,location,types",
    },
  });
}

async function requestGooglePlacesJson(
  url: string | URL,
  options: Parameters<typeof fetchJson>[1],
): Promise<unknown> {
  try {
    return await fetchJson<unknown>(url, options);
  } catch (error) {
    const { upstreamStatus } = readHttpError(error);

    if (upstreamStatus === 429) {
      throw createHttpError(
        "A pesquisa Google Places atingiu temporariamente o limite de pedidos.",
        429,
        { error: "places_rate_limited" },
      );
    }
    if (upstreamStatus === 401 || upstreamStatus === 403) {
      throw createHttpError(
        "A pesquisa Google Places não está configurada corretamente.",
        503,
        { error: "places_not_configured" },
      );
    }

    throw createHttpError(
      "A pesquisa Google Places está temporariamente indisponível.",
      503,
      { error: "places_unavailable" },
    );
  }
}
