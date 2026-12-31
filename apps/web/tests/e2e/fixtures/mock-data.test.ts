import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createDepartureGroups, expectedDepartureGroupCount, waitColorClass } from "@/app/(metro)/[network]/lib/departures";
import { isLineInterrupted, isLineOperational, parseLisbonStatus } from "@/app/(metro)/[network]/lib/status-utils";
import {
  DEFAULT_FAVORITE_GROUP_ID,
  DEFAULT_FAVORITE_GROUP_NAME,
  parseFavoriteGroups,
} from "@/app/(metro)/[network]/home/lib/favorite-groups";
import type { InterruptionSummary } from "@/app/(metro)/[network]/linhas/hooks/useInterruptionSummary";
import { parseElevatorStatistics } from "@/app/(metro)/[network]/mapa/lib/elevator-statistics";
import { liveTrainsFromPayload } from "@/app/(metro)/[network]/mapa/lib/live-map";
import { resolvePlacePrediction, searchPlacePredictions } from "@/app/(metro)/[network]/viagem/lib/journey-search";
import type { DestinationSuggestion } from "@/app/(metro)/[network]/viagem/lib/types";
import { DELETE as deleteWebNotifications } from "@/app/api/web/notifications/route";
import { getNetworkById } from "@/app/lib/metro/config";
import { parseElevatorStatus } from "@/server/features/elevators/elevators.mapper";
import { mapInterruptionSummary } from "@/server/features/interruptions/interruptions.mapper";
import { parseAutocompleteResponse, parsePlaceDetailsResponse } from "@/server/features/places/places.mapper";
import { autocompleteGooglePlaces } from "@/server/features/places/places.service";
import type { GooglePlaceDetailsResult, GooglePlacePredictionResult } from "@/server/features/places/places.types";
import { parseCatalogStationExits } from "@/server/features/station-exits/station-exits.mapper";
import { isLineStatusPayload } from "@/app/lib/metro/line-status";
import { isClosedWaitingPayload, isWaitingPayload, waitingPayloadForStation } from "@/app/lib/metro/waiting";
import { parseServiceStatus } from "@/app/status/lib/service-status-payload";
import {
  CLOSED_WAITING_RESPONSE,
  EMPTY_SERVICE_STATUS_RESPONSE,
  EMPTY_WAITING_RESPONSE,
  lisbonStatusWithInterruptions,
  LONG_WAITING_RESPONSE,
  NEARBY_WAITING_RESPONSE,
  NETWORK_WAITING_RESPONSE,
  PARTIAL_WAITING_RESPONSE,
  PLACES_NOT_CONFIGURED_RESPONSE,
  SERVICE_STATUS_RESPONSE,
  stationExitsNear,
  waitingResponseAfter,
  waitingResponseWithout,
  WEB_NOTIFICATIONS_RESPONSE,
} from "./api-mocks";
import elevators from "./data/lisboa/elevators.json";
import interruptions from "./data/lisboa/interruptions.json";
import oceanarioPredictions from "./data/lisboa/places-autocomplete.json";
import caboDaRocaPredictions from "./data/lisboa/places-autocomplete-cabo-da-roca.json";
import cacilhasPredictions from "./data/lisboa/places-autocomplete-cacilhas.json";
import oceanarioDetails from "./data/lisboa/places-details.json";
import caboDaRocaDetails from "./data/lisboa/places-details-cabo-da-roca.json";
import cacilhasDetails from "./data/lisboa/places-details-cacilhas.json";
import operationalStatus from "./data/lisboa/status-operational.json";
import marquesDePombalWaiting from "./data/lisboa/waiting-marques-de-pombal.json";
import fullNetworkWaiting from "./data/lisboa/waiting-rede-completa.json";
import saldanhaWaiting from "./data/lisboa/waiting-saldanha.json";
import { defaultFavoriteGroup, favoriteGroupsStorageKey, homeFavoriteGroup, lisbonFavoriteGroups } from "./storage";

vi.mock("@/server/features/web-push/web-push.service", () => ({
  removeWebPushNotificationSubscription: vi.fn(),
  saveWebPushNotificationPreferences: vi.fn(),
}));

const DATA_DIRECTORY = fileURLToPath(new URL("./data/", import.meta.url));
const SESSION_TOKEN = "123e4567-e89b-42d3-a456-426614174000";
// Meio-dia em Lisboa, a hora fixa dos testes e2e: as estimativas não dependem da hora em que o teste corre.
const NOON_IN_LISBON = new Date("2026-01-15T12:00:00Z");
// A resposta de tempos tem os quatro sentidos de Marquês de Pombal, com três comboios cada.
const MOCKED_TRAIN_COUNT = 12;
const lisbon = getNetworkById("lisbon");
const marquesDePombal = lisbonStation("MP");
const saldanha = lisbonStation("SA");

/** Cada ficheiro de `data/` é comparado com o que a aplicação produz ou lê; um ficheiro novo tem de entrar aqui. */
const CONTRACT_CHECKS: Record<string, () => void | Promise<void>> = {
  "lisboa/elevators.json": () => expectElevatorStatus(elevators),
  "lisboa/interruptions.json": () => expectInterruptionSummary(interruptions),
  "lisboa/places-autocomplete.json": () => expectPlacePredictions(oceanarioPredictions),
  "lisboa/places-autocomplete-cabo-da-roca.json": () => expectPlacePredictions(caboDaRocaPredictions),
  "lisboa/places-autocomplete-cacilhas.json": () => expectPlacePredictions(cacilhasPredictions),
  "lisboa/places-details.json": () => expectPlaceDetails(oceanarioDetails),
  "lisboa/places-details-cabo-da-roca.json": () => expectPlaceDetails(caboDaRocaDetails),
  "lisboa/places-details-cacilhas.json": () => expectPlaceDetails(cacilhasDetails),
  "lisboa/status-operational.json": () => expectOperationalStatus(operationalStatus),
  "lisboa/waiting-marques-de-pombal.json": () => expectLiveWaitingTimes(marquesDePombalWaiting),
  "lisboa/waiting-rede-completa.json": () => expectFullNetworkWaitingTimes(fullNetworkWaiting),
  "lisboa/waiting-saldanha.json": () => expectSaldanhaWaitingTimes(saldanhaWaiting),
};

function lisbonStation(code: string) {
  const station = lisbon.stations.find((candidate) => candidate.code === code);
  if (!station) throw new Error(`Estação desconhecida: ${code}`);
  return station;
}

function dataFiles() {
  return readdirSync(DATA_DIRECTORY, { recursive: true, encoding: "utf8" })
    .map((path) => path.replaceAll("\\", "/"))
    .filter((path) => path.endsWith(".json"))
    .sort();
}

/** A próxima chamada a `fetch` devolve este corpo, sem sair para a rede. */
function respondOnceWith(body: unknown) {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json(body)));
}

function expectElevatorStatus(payload: typeof elevators) {
  const operatorPage = payload.stations.map(({ name, equipment }) => {
    const rows = equipment.map(({ number, location, label }) => (
      `<tr><td></td><td>${number}</td><td>${location}</td><td>${label}</td></tr>`
    ));
    return `<div class="accordionElev__title"><div>${name}</div></div><tbody>${rows.join("")}</tbody>`;
  }).join("");

  expect(payload).toEqual({ ...parseElevatorStatus(operatorPage), updatedAt: expect.stringMatching(/^\d{4}-.+Z$/) });
  expect(() => parseElevatorStatistics(payload)).not.toThrow();
}

function databaseCounts({ last24Hours, last7Days, last30Days }: InterruptionSummary["lines"][string]) {
  return { last_24_hours: last24Hours, last_7_days: last7Days, last_30_days: last30Days };
}

function expectInterruptionSummary(payload: InterruptionSummary & { updatedAt: string }) {
  const lineBreakdown = Object.fromEntries(
    Object.entries(payload.lines).map(([line, counts]) => [line, databaseCounts(counts)]),
  );
  const databaseRow = { ...databaseCounts(payload), line_breakdown: lineBreakdown, updated_at: payload.updatedAt };
  const summary: InterruptionSummary = mapInterruptionSummary([databaseRow]);

  expect(payload).toEqual(summary);
}

async function expectPlacePredictions(payload: GooglePlacePredictionResult[]) {
  const suggestions = payload.map(({ placeId, name, address, placeType }) => ({
    placePrediction: {
      placeId,
      structuredFormat: { mainText: { text: name }, secondaryText: { text: address } },
      types: [placeType],
    },
  }));
  expect(payload).toEqual(parseAutocompleteResponse({ suggestions }));

  respondOnceWith(payload);
  await expect(searchPlacePredictions("destino", lisbon, SESSION_TOKEN)).resolves.toHaveLength(payload.length);
}

async function expectPlaceDetails(payload: GooglePlaceDetailsResult) {
  const { placeId, address, placeType, latitude, longitude } = payload;
  const googlePlace = { id: placeId, formattedAddress: address, types: [placeType], location: { latitude, longitude } };
  expect(payload).toEqual(parsePlaceDetailsResponse(googlePlace, placeId));

  respondOnceWith(payload);
  const suggestion: DestinationSuggestion = {
    type: "place",
    label: "Destino",
    name: "Destino",
    secondaryLabel: "",
    placeType,
    source: "google",
    placeId,
  };
  const destination = await resolvePlacePrediction(suggestion, SESSION_TOKEN, lisbon);
  expect(destination.coordinates).toEqual([latitude, longitude]);
}

function expectOperationalStatus(payload: unknown) {
  expect(isLineStatusPayload(payload)).toBe(true);
  const lines = parseLisbonStatus(payload);
  expect(lines.map(({ line }) => line).sort()).toEqual([...lisbon.statusLines].sort());
  expect(lines.filter(({ value }) => !isLineOperational(value))).toEqual([]);
}

function expectLiveWaitingTimes(payload: unknown) {
  expect(isWaitingPayload(payload)).toBe(true);
  expect(waitingPayloadForStation(payload, marquesDePombal.code)).toEqual(payload);

  const groups = createDepartureGroups(payload, marquesDePombal, lisbon, NOON_IN_LISBON);
  expect(groups).toHaveLength(expectedDepartureGroupCount(marquesDePombal, lisbon));
  const departures = groups.flatMap((group) => group.trains);
  expect(departures).toHaveLength(MOCKED_TRAIN_COUNT);
  for (const departure of departures) {
    expect(departure).toMatchObject({
      source: "live",
      seconds: expect.any(Number),
      vehicleId: expect.stringMatching(/./),
      time: expect.stringMatching(/^\d{2}:\d{2}$/),
    });
  }
  expect(liveTrainsFromPayload(payload, lisbon)).toHaveLength(MOCKED_TRAIN_COUNT);
}

function expectFullNetworkWaitingTimes(payload: unknown) {
  expect(isWaitingPayload(payload)).toBe(true);
  const trains = liveTrainsFromPayload(payload, lisbon);
  expect(trains).toHaveLength(43);
  expect(new Set(trains.map((train) => train.line))).toEqual(new Set(lisbon.statusLines));
}

/** Só um sentido tem tempos reais; a aplicação completa os outros com estimativas. */
function expectSaldanhaWaitingTimes(payload: unknown) {
  expect(isWaitingPayload(payload)).toBe(true);
  expect(waitingPayloadForStation(payload, saldanha.code)).toEqual(payload);

  const groups = createDepartureGroups(payload, saldanha, lisbon, NOON_IN_LISBON);
  const liveGroups = groups.filter((group) => group.source === "live");
  expect(liveGroups).toHaveLength(1);
  expect(liveGroups[0]).toMatchObject({ line: "Amarela", destination: "Odivelas" });
  expect(liveGroups[0].trains.map((train) => train.seconds)).toEqual([304, 604, 904]);
}

describe("dados de mock dos testes e2e", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("todos os ficheiros de dados têm uma validação", () => {
    expect(dataFiles()).toEqual(Object.keys(CONTRACT_CHECKS).sort());
  });

  it.each(Object.entries(CONTRACT_CHECKS))("%s respeita o contrato da aplicação", async (_path, check) => {
    await check();
  });

  it.each([SERVICE_STATUS_RESPONSE, EMPTY_SERVICE_STATUS_RESPONSE])(
    "o estado das fontes $status é aceite e tem 90 dias seguidos por fonte",
    (response) => {
      expect(parseServiceStatus(response)).toEqual(response);
      for (const { days } of response.services) {
        const times = days.map(({ date }) => Date.parse(date));
        expect(days).toHaveLength(90);
        expect(times.slice(1).map((time, index) => time - times[index])).toEqual(Array(89).fill(86_400_000));
      }
    },
  );

  it("as linhas interrompidas são lidas como interrompidas", () => {
    const lines = parseLisbonStatus(lisbonStatusWithInterruptions(["verde"]));
    const interruptedLines = lines.filter(({ value }) => isLineInterrupted(value));

    expect(interruptedLines.map(({ line }) => line)).toEqual(["Verde"]);
  });

  it("a resposta de circulação encerrada segue o contrato e não gera partidas", () => {
    expect(isClosedWaitingPayload(CLOSED_WAITING_RESPONSE)).toBe(true);
    expect(createDepartureGroups(CLOSED_WAITING_RESPONSE, marquesDePombal, lisbon, NOON_IN_LISBON)).toEqual([]);
  });

  it("a resposta da rede junta as estações sem acrescentar comboios ao mapa", () => {
    expect(waitingPayloadForStation(NETWORK_WAITING_RESPONSE, marquesDePombal.code)).toEqual(marquesDePombalWaiting);
    expect(waitingPayloadForStation(NETWORK_WAITING_RESPONSE, saldanha.code)).toEqual(saldanhaWaiting);

    const fetchedAt = NOON_IN_LISBON.getTime();
    // Saldanha acrescenta previsões aos comboios que já existiam, sem os mudar de sítio.
    const trainsWithoutPredictions = (payload: unknown) => (
      liveTrainsFromPayload(payload, lisbon, { fetchedAt }).map((train) => ({ ...train, predictions: [] }))
    );
    expect(trainsWithoutPredictions(NETWORK_WAITING_RESPONSE)).toEqual(trainsWithoutPredictions(marquesDePombalWaiting));
  });

  it("sem um veículo, a rede mantém o formato e perde só esse comboio", () => {
    const payload = waitingResponseWithout("1A");
    const vehicleIds = liveTrainsFromPayload(payload, lisbon).map((train) => train.vehicleId);

    expect(isWaitingPayload(payload)).toBe(true);
    expect(vehicleIds).toHaveLength(MOCKED_TRAIN_COUNT - 1);
    expect(vehicleIds).not.toContain("1A");
  });

  it("com o tempo a passar, a rede mantém os comboios e os tempos descem até zero", () => {
    const payload = waitingResponseAfter(100);
    const fetchedAt = NOON_IN_LISBON.getTime();
    const trains = liveTrainsFromPayload(payload, lisbon, { fetchedAt });

    expect(isWaitingPayload(payload)).toBe(true);
    expect(trains).toHaveLength(MOCKED_TRAIN_COUNT);
    expect(trains.find((train) => train.vehicleId === "1A")?.seconds).toBe(0);
    expect(trains.find((train) => train.vehicleId === "2A")?.seconds).toBe(289);
  });

  it("uma estação sem comboios fica só com estimativas", () => {
    const groups = createDepartureGroups(EMPTY_WAITING_RESPONSE, marquesDePombal, lisbon, NOON_IN_LISBON);

    expect(new Set(groups.map((group) => group.source))).toEqual(new Set(["estimated"]));
  });

  it("os tempos próximos têm um sentido \"agora\", um \"em breve\" e um normal", () => {
    const groups = createDepartureGroups(NEARBY_WAITING_RESPONSE, marquesDePombal, lisbon, NOON_IN_LISBON);
    const liveGroups = groups.filter((group) => group.source === "live");

    expect(liveGroups.map(({ line, destination, trains }) => [line, destination, waitColorClass(trains[0])])).toEqual([
      ["Amarela", "Odivelas", "now"],
      ["Amarela", "Rato", "soon"],
      ["Azul", "Reboleira", ""],
    ]);
  });

  it("os tempos compridos são todos reais e têm mais de 10 minutos", () => {
    const groups = createDepartureGroups(LONG_WAITING_RESPONSE, marquesDePombal, lisbon, NOON_IN_LISBON);

    expect(groups.map(({ source, trains }) => [source, trains.map((train) => train.seconds)])).toEqual(
      Array.from({ length: 4 }, () => ["live", [689, 1289, 1889]]),
    );
  });

  it("os tempos parciais só têm um sentido real; os restantes são estimados", () => {
    const groups = createDepartureGroups(PARTIAL_WAITING_RESPONSE, marquesDePombal, lisbon, NOON_IN_LISBON);

    expect(groups.map(({ directionKey, source }) => [directionKey, source])).toEqual([
      ["Amarela toward-start", "live"],
      ["Azul toward-start", "estimated"],
      ["Azul toward-end", "estimated"],
      ["Amarela toward-end", "estimated"],
    ]);
  });

  it("a saída da estação tem o formato do catálogo", () => {
    const catalogPage = `<ul class="exit-list"><li class="lift"><a href="?query=38.7,-9.1">Rua</a></li></ul>`;
    const [mockedExit] = stationExitsNear(38.7246, -9.15);
    const [catalogExit] = parseCatalogStationExits(catalogPage, "mp");

    expect(Object.keys(mockedExit).sort()).toEqual(Object.keys(catalogExit).sort());
  });

  it("o erro de pesquisa de locais por configurar é o do servidor", async () => {
    // A chave tem de ficar vazia: o erro surge antes do pedido. Com uma chave, o pedido ia mesmo à Google.
    const environment = { ...process.env, GOOGLE_MAPS_API_KEY: "" };

    await expect(autocompleteGooglePlaces("destino", SESSION_TOKEN, "lisbon", environment))
      .rejects.toMatchObject({ status: 503, payload: PLACES_NOT_CONFIGURED_RESPONSE });
  });

  it("a resposta das notificações é a do servidor", async () => {
    const response = await deleteWebNotifications(new Request("https://metrolivetime.pt/api/web/notifications", {
      method: "DELETE",
      headers: { "content-type": "application/json", origin: "https://metrolivetime.pt" },
      body: JSON.stringify({ installationId: `web-${SESSION_TOKEN}` }),
    }));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(WEB_NOTIFICATIONS_RESPONSE);
  });

  it("os grupos de favoritos são lidos sem alterações", () => {
    const defaultGroup = defaultFavoriteGroup(["MP"]);
    const homeGroup = homeFavoriteGroup(["MP"], { MP: "Amarela toward-start" });
    const storedText = lisbonFavoriteGroups([defaultGroup, homeGroup])[favoriteGroupsStorageKey("lisbon")];
    const stored: unknown = JSON.parse(storedText);

    // A aplicação acrescenta o mapa de sentidos vazio aos grupos que não o têm.
    expect(parseFavoriteGroups(stored, lisbon)?.groups).toEqual([{ ...defaultGroup, stationDirections: {} }, homeGroup]);
    expect(defaultGroup).toMatchObject({ id: DEFAULT_FAVORITE_GROUP_ID, name: DEFAULT_FAVORITE_GROUP_NAME });
  });
});
