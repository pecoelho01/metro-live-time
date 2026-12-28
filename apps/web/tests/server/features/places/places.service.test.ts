import { beforeEach, describe, expect, it, vi } from "vitest";
import { getNetworkById } from "@/app/lib/metro/config";
import type { NetworkId } from "@/app/lib/metro/types";
import { fetchJson } from "@/server/http";
import {
  autocompleteGooglePlaces,
  getGooglePlaceDetails,
} from "@/server/features/places/places.service";

vi.mock("@/server/http", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/http")>();
  return { ...actual, fetchJson: vi.fn() };
});

const fetchJsonMock = vi.mocked(fetchJson);
const environment: NodeJS.ProcessEnv = { ...process.env, GOOGLE_MAPS_API_KEY: "test-api-key" };
const sessionToken = "123e4567-e89b-42d3-a456-426614174000";

describe("Google Places", () => {
  beforeEach(() => {
    fetchJsonMock.mockReset();
  });

  it("restringe o autocomplete à rede e devolve previsões válidas", async () => {
    fetchJsonMock.mockResolvedValue({
      suggestions: [
        {
          placePrediction: {
            placeId: "ChIJ-valid-place-id",
            structuredFormat: {
              mainText: { text: "ISCTE" },
              secondaryText: { text: "Avenida das Forças Armadas, Lisboa" },
            },
            types: ["university", "point_of_interest"],
          },
        },
      ],
    });

    await expect(autocompleteGooglePlaces(
      "ISCTE",
      sessionToken,
      "lisbon",
      environment,
    )).resolves.toEqual([{
      placeId: "ChIJ-valid-place-id",
      name: "ISCTE",
      address: "Avenida das Forças Armadas, Lisboa",
      placeType: "university",
    }]);

    const [url, options] = fetchJsonMock.mock.calls[0];
    expect(url).toBe("https://places.googleapis.com/v1/places:autocomplete");
    expect(options?.headers).toMatchObject({ "x-goog-api-key": "test-api-key" });
    const requestBody = JSON.parse(options?.body || "{}");
    expect(requestBody).toMatchObject({
      input: "ISCTE",
      includedRegionCodes: ["pt"],
      sessionToken,
    });
    expect(requestBody.locationRestriction.rectangle.low.latitude).toBe(38.35);
    expect(requestBody.locationRestriction.rectangle.high.latitude).toBe(39.05);
  });

  it.each<NetworkId>(["lisbon", "porto"])(
    "abrange todas as estações de %s com margem geográfica",
    async (networkId) => {
      fetchJsonMock.mockResolvedValue({ suggestions: [] });

      await autocompleteGooglePlaces("Metro", sessionToken, networkId, environment);

      const [, options] = fetchJsonMock.mock.calls[0];
      const requestBody = JSON.parse(options?.body || "{}");
      const bounds = requestBody.locationRestriction.rectangle;
      const stationCoordinates = Object.values(getNetworkById(networkId).coordinates);

      for (const [latitude, longitude] of stationCoordinates) {
        expect(latitude).toBeGreaterThan(bounds.low.latitude);
        expect(latitude).toBeLessThan(bounds.high.latitude);
        expect(longitude).toBeGreaterThan(bounds.low.longitude);
        expect(longitude).toBeLessThan(bounds.high.longitude);
      }
    },
  );

  it.each([
    null,
    { suggestions: {} },
    { suggestions: [null] },
    {
      suggestions: [{
        placePrediction: {
          placeId: "ChIJ-valid-place-id",
          structuredFormat: { mainText: { text: "ISCTE" }, secondaryText: { text: {} } },
        },
      }],
    },
  ])("rejeita uma resposta de autocomplete malformada", async (response) => {
    fetchJsonMock.mockResolvedValue(response);

    await expect(autocompleteGooglePlaces(
      "ISCTE",
      sessionToken,
      "lisbon",
      environment,
    )).rejects.toMatchObject({ status: 502, payload: { error: "invalid_places_response" } });
  });

  it("pede apenas campos Essentials ao confirmar o destino", async () => {
    fetchJsonMock.mockResolvedValue({
      id: "ChIJ-valid-place-id",
      formattedAddress: "Avenida das Forças Armadas, Lisboa",
      location: { latitude: 38.7486, longitude: -9.154 },
      types: ["university", "point_of_interest"],
    });

    await expect(getGooglePlaceDetails(
      "ChIJ-valid-place-id",
      sessionToken,
      "lisbon",
      environment,
    )).resolves.toEqual({
      placeId: "ChIJ-valid-place-id",
      address: "Avenida das Forças Armadas, Lisboa",
      latitude: 38.7486,
      longitude: -9.154,
      placeType: "university",
    });

    const [, options] = fetchJsonMock.mock.calls[0];
    expect(options?.headers?.["x-goog-fieldmask"]).toBe("id,formattedAddress,location,types");
    expect(options?.headers?.["x-goog-fieldmask"]).not.toContain("displayName");
    expect(options?.headers?.["x-goog-fieldmask"]).not.toContain("primaryType");
  });

  it("falha explicitamente quando a chave não está configurada", async () => {
    await expect(autocompleteGooglePlaces(
      "ISCTE",
      sessionToken,
      "lisbon",
      { ...process.env, GOOGLE_MAPS_API_KEY: "" },
    )).rejects.toMatchObject({ status: 503, payload: { error: "places_not_configured" } });
    expect(fetchJsonMock).not.toHaveBeenCalled();
  });

  it.each([
    [{}, sessionToken, "invalid_places_query"],
    ["ISCTE", [sessionToken], "invalid_places_session"],
  ])("rejeita tipos de entrada não textuais", async (query, token, errorCode) => {
    await expect(autocompleteGooglePlaces(
      query,
      token,
      "lisbon",
      environment,
    )).rejects.toMatchObject({ status: 400, payload: { error: errorCode } });
    expect(fetchJsonMock).not.toHaveBeenCalled();
  });

  it("rejeita um placeId não textual antes do pedido externo", async () => {
    await expect(getGooglePlaceDetails(
      ["ChIJ-valid-place-id"],
      sessionToken,
      "lisbon",
      environment,
    )).rejects.toMatchObject({ status: 400, payload: { error: "invalid_place_id" } });
    expect(fetchJsonMock).not.toHaveBeenCalled();
  });

  it.each([
    [401, "places_not_configured", 503],
    [403, "places_not_configured", 503],
    [429, "places_rate_limited", 429],
    [500, "places_unavailable", 503],
  ] as const)(
    "normaliza o erro %s da Google sem expor o payload",
    async (upstreamStatus, publicError, publicStatus) => {
      fetchJsonMock.mockRejectedValue(Object.assign(
        new Error("API key test-api-key is invalid"),
        {
          status: 502,
          upstreamStatus,
          payload: {
            error: {
              code: upstreamStatus,
              message: "API key test-api-key is invalid",
              status: "PERMISSION_DENIED",
            },
          },
        },
      ));

      const publicFailure = await autocompleteGooglePlaces(
        "ISCTE",
        sessionToken,
        "lisbon",
        environment,
      ).catch((error: unknown) => error) as {
        status: number;
        payload: unknown;
      };

      expect(publicFailure).toMatchObject({
        status: publicStatus,
        payload: { error: publicError },
      });
      expect(publicFailure.payload).toEqual({ error: publicError });
    },
  );

  it("normaliza também erros da Google na confirmação de detalhes", async () => {
    fetchJsonMock.mockRejectedValue(Object.assign(new Error("timeout"), {
      status: 504,
      payload: { error: { message: "internal upstream detail" } },
    }));

    await expect(getGooglePlaceDetails(
      "ChIJ-valid-place-id",
      sessionToken,
      "lisbon",
      environment,
    )).rejects.toMatchObject({ status: 503, payload: { error: "places_unavailable" } });
  });

  it("rejeita respostas de detalhes sem coordenadas", async () => {
    fetchJsonMock.mockResolvedValue({ id: "ChIJ-valid-place-id", formattedAddress: "Lisboa" });

    await expect(getGooglePlaceDetails(
      "ChIJ-valid-place-id",
      sessionToken,
      "lisbon",
      environment,
    )).rejects.toMatchObject({ status: 502, payload: { error: "invalid_places_response" } });
  });

  it.each([
    { latitude: "38.7486", longitude: -9.154 },
    { latitude: ["38.7486"], longitude: -9.154 },
    { latitude: null, longitude: -9.154 },
  ])("rejeita coordenadas de tipos inválidos", async (location) => {
    fetchJsonMock.mockResolvedValue({
      id: "ChIJ-valid-place-id",
      formattedAddress: "Lisboa",
      location,
      types: ["university"],
    });

    await expect(getGooglePlaceDetails(
      "ChIJ-valid-place-id",
      sessionToken,
      "lisbon",
      environment,
    )).rejects.toMatchObject({ status: 502, payload: { error: "invalid_places_response" } });
  });

  it("rejeita uma resposta nula de detalhes", async () => {
    fetchJsonMock.mockResolvedValue(null);

    await expect(getGooglePlaceDetails(
      "ChIJ-valid-place-id",
      sessionToken,
      "lisbon",
      environment,
    )).rejects.toMatchObject({ status: 502, payload: { error: "invalid_places_response" } });
  });

  it.each([
    { id: {}, formattedAddress: "Lisboa" },
    { id: "ChIJ-valid-place-id", formattedAddress: {} },
  ])("rejeita campos textuais malformados nos detalhes", async (fields) => {
    fetchJsonMock.mockResolvedValue({
      ...fields,
      location: { latitude: 38.7486, longitude: -9.154 },
      types: ["university"],
    });

    await expect(getGooglePlaceDetails(
      "ChIJ-valid-place-id",
      sessionToken,
      "lisbon",
      environment,
    )).rejects.toMatchObject({ status: 502, payload: { error: "invalid_places_response" } });
  });

  it.each([
    ["Cascais", 38.6979, -9.4215],
    ["Setúbal", 38.5244, -8.8882],
    ["Montijo", 38.7067, -8.9739],
  ])("aceita o destino periférico %s", async (_name, latitude, longitude) => {
    fetchJsonMock.mockResolvedValue({
      id: "ChIJ-valid-place-id",
      formattedAddress: _name,
      location: { latitude, longitude },
      types: ["locality"],
    });

    await expect(getGooglePlaceDetails(
      "ChIJ-valid-place-id",
      sessionToken,
      "lisbon",
      environment,
    )).resolves.toMatchObject({ latitude, longitude });
  });

  it.each([
    ["Oliveira de Azeméis", 40.84, -8.48],
    ["Arouca", 40.9333, -8.25],
  ])("aceita o destino metropolitano do Porto %s", async (_name, latitude, longitude) => {
    fetchJsonMock.mockResolvedValue({
      id: "ChIJ-valid-place-id",
      formattedAddress: _name,
      location: { latitude, longitude },
      types: ["locality"],
    });

    await expect(getGooglePlaceDetails(
      "ChIJ-valid-place-id",
      sessionToken,
      "porto",
      environment,
    )).resolves.toMatchObject({ latitude, longitude });
  });

  it("rejeita detalhes de um local fora da rede escolhida", async () => {
    fetchJsonMock.mockResolvedValue({
      id: "ChIJ-valid-place-id",
      formattedAddress: "Porto",
      location: { latitude: 41.1579, longitude: -8.6291 },
      types: ["point_of_interest"],
    });

    await expect(getGooglePlaceDetails(
      "ChIJ-valid-place-id",
      sessionToken,
      "lisbon",
      environment,
    )).rejects.toMatchObject({ status: 422, payload: { error: "place_outside_network" } });
  });
});
