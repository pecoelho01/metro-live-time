import type { Page, Request, Route } from "@playwright/test";
import type { HealthPayload } from "@/app/admin/status/lib/types";
import type { ServiceDay, ServiceStatus, ServiceStatusPayload } from "@/app/lib/service-status.types";
import type { StationExit } from "@/server/features/station-exits/station-exits.types";
import lisbonElevators from "./data/lisboa/elevators.json";
import lisbonInterruptions from "./data/lisboa/interruptions.json";
import placesAutocomplete from "./data/lisboa/places-autocomplete.json";
import caboDaRocaAutocomplete from "./data/lisboa/places-autocomplete-cabo-da-roca.json";
import cacilhasAutocomplete from "./data/lisboa/places-autocomplete-cacilhas.json";
import placesDetails from "./data/lisboa/places-details.json";
import caboDaRocaDetails from "./data/lisboa/places-details-cabo-da-roca.json";
import cacilhasDetails from "./data/lisboa/places-details-cacilhas.json";
import lisbonOperationalStatus from "./data/lisboa/status-operational.json";
import marquesDePombalWaiting from "./data/lisboa/waiting-marques-de-pombal.json";
import fullNetworkWaiting from "./data/lisboa/waiting-rede-completa.json";
import saldanhaWaiting from "./data/lisboa/waiting-saldanha.json";

/**
 * Locais a mais de 1,2 km de qualquer estação (`MAX_METRO_WALKING_DISTANCE`): Cacilhas liga ao metro pelo
 * terminal fluvial do Cais do Sodré; o Cabo da Roca não tem ligação recomendada e só oferece o Google Maps.
 */
const DISTANT_PLACES = {
  cacilhas: { autocomplete: cacilhasAutocomplete, details: cacilhasDetails },
  caboDaRoca: { autocomplete: caboDaRocaAutocomplete, details: caboDaRocaDetails },
};
export type DistantPlace = keyof typeof DISTANT_PLACES;

/** Valores em minúsculas, como a API do Metro de Lisboa os devolve por linha. */
export type LisbonLineName = "amarela" | "azul" | "verde" | "vermelha";

const LISBON_LINE_NAMES: LisbonLineName[] = ["amarela", "azul", "verde", "vermelha"];
const INTERRUPTED_LINE_STATUS = "Circulação interrompida";
/**
 * Resposta de /api/waiting/ALL, usada pelo mapa e por quem mostra várias estações (favoritos e viagens). Em Saldanha
 * só há os comboios da Amarela que já passaram em Marquês de Pombal: o mapa continua com os mesmos 12 comboios.
 */
export const NETWORK_WAITING_RESPONSE = {
  ...marquesDePombalWaiting,
  resposta: [...marquesDePombalWaiting.resposta, ...saldanhaWaiting.resposta],
};
type NetworkWaitingRecord = (typeof NETWORK_WAITING_RESPONSE)["resposta"][number];

/** A resposta da rede sem o veículo indicado, como quando a API deixa de o prever. */
export function waitingResponseWithout(vehicleId: string) {
  function withoutVehicle(record: NetworkWaitingRecord) {
    return {
      ...record,
      comboio: record.comboio === vehicleId ? "" : record.comboio,
      comboio2: record.comboio2 === vehicleId ? "" : record.comboio2,
      comboio3: record.comboio3 === vehicleId ? "" : record.comboio3,
    };
  }

  return { ...NETWORK_WAITING_RESPONSE, resposta: NETWORK_WAITING_RESPONSE.resposta.map(withoutVehicle) };
}

/** A resposta da rede com os tempos reduzidos pelos segundos que passaram, até zero. */
export function waitingResponseAfter(elapsedSeconds: number) {
  function remainingTime(seconds: string) {
    return String(Math.max(0, Number(seconds) - elapsedSeconds));
  }

  function withRemainingTimes(record: NetworkWaitingRecord) {
    return {
      ...record,
      tempoChegada1: remainingTime(record.tempoChegada1),
      tempoChegada2: remainingTime(record.tempoChegada2),
      tempoChegada3: remainingTime(record.tempoChegada3),
    };
  }

  return { ...NETWORK_WAITING_RESPONSE, resposta: NETWORK_WAITING_RESPONSE.resposta.map(withRemainingTimes) };
}

const WAITING_BY_STATION_CODE: Record<string, unknown> = {
  MP: marquesDePombalWaiting,
  SA: saldanhaWaiting,
  ALL: NETWORK_WAITING_RESPONSE,
};
export const EMPTY_WAITING_RESPONSE = { resposta: [], codigo: "200" };
/** O Metro indica a circulação encerrada. */
export const CLOSED_WAITING_RESPONSE = { resposta: [], isClosed: true };
export const WEB_NOTIFICATIONS_RESPONSE = { ok: true };
export const PLACES_NOT_CONFIGURED_RESPONSE = { error: "places_not_configured" };
// Desvio pequeno para a saída ficar a poucos metros do centro da estação.
const STATION_EXIT_OFFSET_DEGREES = 0.0004;
const API_ROUTES = {
  status: "**/api/status",
  waiting: "**/api/waiting/*",
  elevators: "**/api/elevators",
  interruptions: "**/api/interruptions",
  stationExits: "**/api/station-exits?*",
  placesAutocomplete: "**/api/places/autocomplete",
  placesDetails: "**/api/places/details",
  webNotifications: "**/api/web/notifications",
  serviceStatus: "**/api/service-status",
};
export type ApiEndpoint = keyof typeof API_ROUTES;

export const NEARBY_WAITING_RESPONSE = {
  resposta: [
    { stop_id: "MP", linha: "Amarela", destino: "OD", tempoChegada1: "90" },
    { stop_id: "MP", linha: "Amarela", destino: "RA", tempoChegada1: "240" },
    { stop_id: "MP", linha: "Azul", destino: "RB", tempoChegada1: "480" },
  ],
  codigo: "200",
};

/** Tempos com 7 caracteres ("11m 29s"). */
export const LONG_WAITING_RESPONSE = {
  resposta: ["OD", "RA", "RB", "SP"].map((destino) => ({
    stop_id: "MP",
    linha: destino === "OD" || destino === "RA" ? "Amarela" : "Azul",
    destino,
    tempoChegada1: "689",
    tempoChegada2: "1289",
    tempoChegada3: "1889",
  })),
  codigo: "200",
};

/** Só o sentido Odivelas tem tempo; a API devolve "--" nos sentidos sem previsão. */
export const PARTIAL_WAITING_RESPONSE = {
  resposta: [
    { stop_id: "MP", linha: "Amarela", destino: "OD", tempoChegada1: "480" },
    { stop_id: "MP", linha: "Amarela", destino: "RA", tempoChegada1: "--" },
    { stop_id: "MP", linha: "Azul", destino: "RB", tempoChegada1: "--" },
    { stop_id: "MP", linha: "Azul", destino: "SP", tempoChegada1: "--" },
  ],
  codigo: "200",
};

/** Um comboio em cada sentido da Amarela, no mesmo ponto entre Picoas e Saldanha (105 s de viagem). */
const CROSSING_WAITING_RESPONSE = {
  resposta: [
    { stop_id: "SA", linha: "Amarela", destino: "43", comboio: "1A", tempoChegada1: "52" },
    { stop_id: "PI", linha: "Amarela", destino: "48", comboio: "2A", tempoChegada1: "53" },
  ],
  codigo: "200",
};

/** Um serviço em cada estado, com nomes, diagnósticos e latências de larguras diferentes. */
const ADMIN_HEALTH_RESPONSE = {
  status: "degraded",
  checkedAt: "2026-01-15T12:00:00.000Z",
  checks: [
    { id: "line-status", name: "Estado das linhas", status: "available", latencyMs: 8, detail: "4 linhas." },
    {
      id: "waiting-times",
      name: "Tempos em tempo real",
      status: "degraded",
      latencyMs: 1204,
      detail: "Resposta sem tempos em algumas estações.",
    },
    {
      id: "interruptions",
      name: "Histórico de interrupções",
      status: "unavailable",
      latencyMs: 30_000,
      detail: "A fonte não respondeu.",
      statusCode: 504,
    },
  ],
  configuration: { metroCredentials: true, interruptionHistory: false },
} satisfies HealthPayload;

const SERVICE_STATUS_DAYS = 90;
const LAST_SERVICE_STATUS_DAY = "2026-01-15";
const DAY_MS = 86_400_000;
// Como no servidor, a disponibilidade só desconta o tempo em baixo.
const DAY_UPTIMES: Record<ServiceStatus, number | null> = {
  operational: 100,
  degraded: 100,
  outage: 80,
  no_data: null,
};
// Os dias anteriores ao início das medições e os dias com problemas; os restantes são operacionais.
const UNMEASURED_DAYS: Record<string, ServiceStatus> = { "2025-10-18": "no_data", "2025-10-19": "no_data" };

/** Uma fonte em cada situação: com uma falha já resolvida, com um incidente aberto e sem problemas. */
export const SERVICE_STATUS_RESPONSE: ServiceStatusPayload = {
  status: "degraded",
  checkedAt: "2026-01-15T11:59:00.000Z",
  services: [
    {
      id: "waiting-times",
      status: "operational",
      uptimePercentage: 99.96,
      days: serviceStatusDays({ ...UNMEASURED_DAYS, "2025-12-03": "outage" }),
    },
    {
      id: "line-status",
      status: "degraded",
      uptimePercentage: 100,
      days: serviceStatusDays({ ...UNMEASURED_DAYS, "2026-01-15": "degraded" }),
    },
    { id: "elevators", status: "operational", uptimePercentage: 100, days: serviceStatusDays(UNMEASURED_DAYS) },
  ],
  incidents: [
    {
      id: "e2e-tempos",
      serviceId: "waiting-times",
      status: "outage",
      startedAt: "2025-12-03T08:10:00.000Z",
      endedAt: "2025-12-03T09:25:00.000Z",
    },
    {
      id: "e2e-linhas",
      serviceId: "line-status",
      status: "degraded",
      startedAt: "2026-01-15T10:30:00.000Z",
      endedAt: null,
    },
  ],
};

/** Antes da primeira medição. */
export const EMPTY_SERVICE_STATUS_RESPONSE: ServiceStatusPayload = {
  status: "no_data",
  checkedAt: null,
  services: SERVICE_STATUS_RESPONSE.services.map(({ id }) => (
    { id, status: "no_data", uptimePercentage: null, days: serviceStatusDays({}, "no_data") }
  )),
  incidents: [],
};

function serviceStatusDays(
  statusByDate: Record<string, ServiceStatus>,
  defaultStatus: ServiceStatus = "operational",
): ServiceDay[] {
  const lastDay = Date.parse(`${LAST_SERVICE_STATUS_DAY}T00:00:00Z`);
  return Array.from({ length: SERVICE_STATUS_DAYS }, (_, index) => {
    const date = new Date(lastDay - (SERVICE_STATUS_DAYS - 1 - index) * DAY_MS).toISOString().slice(0, 10);
    const status = statusByDate[date] ?? defaultStatus;
    return { date, status, uptimePercentage: DAY_UPTIMES[status] };
  });
}

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost"]);
const MAP_TILES_HOST = "tiles.openfreemap.org";
export const MAP_STYLES_URL = `https://${MAP_TILES_HOST}/styles/**`;
// Estilo mínimo do mapa 3D: um fundo liso e a fonte dos prédios, com mosaicos vazios e sem textos nem ícones.
const MAP_STYLE = {
  version: 8,
  sources: {
    openmaptiles: { type: "vector", tiles: [`https://${MAP_TILES_HOST}/e2e/{z}/{x}/{y}.pbf`], maxzoom: 14 },
  },
  layers: [
    { id: "background", type: "background", paint: { "background-color": "#e8edf0" } },
    { id: "building", type: "fill", source: "openmaptiles", "source-layer": "building" },
  ],
};
// PNG transparente de 1 × 1 px: os mosaicos externos do mapa ficam vazios em vez de aparecerem como imagens
// partidas (o WebKit desenha um "?"), o que tornaria as capturas feias e dependentes do browser.
const TRANSPARENT_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

/**
 * Responde a todos os pedidos para /api/* com dados fixos e bloqueia pedidos externos (Google Maps, fontes),
 * para os testes não dependerem da rede nem de segredos. As rotas registadas depois têm prioridade,
 * por isso cada teste pode sobrepor uma resposta. Um pedido /api/* sem mock recebe 503 e é comunicado através de
 * `onUnmockedRequest`.
 */
export async function mockMetroApi(page: Page, onUnmockedRequest: (request: Request) => void) {
  await page.route(isExternalRequest, respondToExternalRequest);
  await page.route(`https://${MAP_TILES_HOST}/**`, respondToMapRequest);
  await page.route("**/api/**", (route) => {
    onUnmockedRequest(route.request());
    return respondServiceUnavailable(route);
  });
  await page.route(API_ROUTES.status, (route) => route.fulfill({ json: lisbonOperationalStatus }));
  await page.route(API_ROUTES.waiting, respondWithStationWaiting);
  await page.route(API_ROUTES.elevators, (route) => route.fulfill({ json: lisbonElevators }));
  await page.route(API_ROUTES.interruptions, (route) => route.fulfill({ json: lisbonInterruptions }));
  await page.route(API_ROUTES.stationExits, respondWithStationExit);
  await page.route(API_ROUTES.placesAutocomplete, (route) => route.fulfill({ json: placesAutocomplete }));
  await page.route(API_ROUTES.placesDetails, (route) => route.fulfill({ json: placesDetails }));
  await page.route(API_ROUTES.webNotifications, (route) => route.fulfill({ json: WEB_NOTIFICATIONS_RESPONSE }));
  await mockServiceStatus(page, SERVICE_STATUS_RESPONSE);
}

/** Substitui o estado das fontes de dados. */
export async function mockServiceStatus(page: Page, response: ServiceStatusPayload) {
  await page.route(API_ROUTES.serviceStatus, (route) => route.fulfill({ json: response }));
}

/** As APIs da área reservada não são mockadas por defeito: só os testes do admin as usam. */
export async function mockAdminApi(page: Page, { isSessionActive }: { isSessionActive: boolean }) {
  await page.route("**/api/admin-auth", (route) => route.fulfill({ json: { authenticated: isSessionActive } }));
  await page.route("**/api/admin-health", (route) => route.fulfill({ json: ADMIN_HEALTH_RESPONSE }));
}

/** O estado passa a ter o texto indicado em cada linha; as restantes continuam em funcionamento normal. */
export async function mockLineStatuses(page: Page, statuses: Partial<Record<LisbonLineName, string>>) {
  const statusResponse = { resposta: { ...lisbonOperationalStatus.resposta, ...statuses }, codigo: "200" };
  await page.route(API_ROUTES.status, (route) => route.fulfill({ json: statusResponse }));
}

export async function mockInterruptedLines(page: Page, interruptedLines: LisbonLineName[]) {
  const statusResponse = lisbonStatusWithInterruptions(interruptedLines);
  await page.route(API_ROUTES.status, (route) => route.fulfill({ json: statusResponse }));
}

/** Marquês de Pombal passa a ter um sentido "agora" (menos de 3 min), um "em breve" (3 a 5 min) e um normal. */
export async function mockNearbyTrains(page: Page) {
  await page.route(API_ROUTES.waiting, (route) => route.fulfill({ json: NEARBY_WAITING_RESPONSE }));
}

/** A rede deixa de trazer o veículo indicado. */
export async function mockMissingTrain(page: Page, vehicleId: string) {
  const response = waitingResponseWithout(vehicleId);
  await page.route(API_ROUTES.waiting, (route) => route.fulfill({ json: response }));
}

/** Repõe a resposta normal; `unroute` retira também o mock base, por isso é preciso voltar a registá-lo. */
export async function restoreWaitingTimes(page: Page) {
  await page.unroute(API_ROUTES.waiting);
  await page.route(API_ROUTES.waiting, respondWithStationWaiting);
}

/** Os comboios passam a aproximar-se: os tempos descem desde o primeiro pedido. Usa o relógio real. */
export async function mockMovingTrains(page: Page) {
  let firstRequestAt: number | null = null;
  await page.route(API_ROUTES.waiting, (route) => {
    firstRequestAt ??= Date.now();
    const elapsedSeconds = Math.round((Date.now() - firstRequestAt) / 1_000);
    return route.fulfill({ json: waitingResponseAfter(elapsedSeconds) });
  });
}

/** A rede passa a ter só dois comboios, a cruzarem-se. */
export async function mockCrossingTrains(page: Page) {
  await page.route(API_ROUTES.waiting, (route) => route.fulfill({ json: CROSSING_WAITING_RESPONSE }));
}

/** A rede passa a ter a densidade de uma resposta real: 43 comboios, alguns já com a viagem de regresso prevista. */
export async function mockDenseNetwork(page: Page) {
  await page.route(API_ROUTES.waiting, (route) => route.fulfill({ json: fullNetworkWaiting }));
}

/** Marquês de Pombal passa a ter tempo real só no sentido Odivelas; os restantes são estimados. */
export async function mockPartialWaitingTimes(page: Page) {
  await page.route(API_ROUTES.waiting, (route) => route.fulfill({ json: PARTIAL_WAITING_RESPONSE }));
}

/** Marquês de Pombal passa a ter todos os tempos com mais de 10 minutos. */
export async function mockLongWaitingTimes(page: Page) {
  await page.route(API_ROUTES.waiting, (route) => route.fulfill({ json: LONG_WAITING_RESPONSE }));
}

/** O endpoint passa a responder 503, como quando o fornecedor está em baixo. */
export async function mockApiFailure(page: Page, endpoint: ApiEndpoint) {
  await page.route(API_ROUTES[endpoint], respondServiceUnavailable);
}

/** Simula o servidor sem GOOGLE_MAPS_API_KEY, como acontece em desenvolvimento sem segredos. */
export async function mockPlacesNotConfigured(page: Page) {
  await page.route(API_ROUTES.placesAutocomplete, (route) => route.fulfill({
    status: 503,
    json: PLACES_NOT_CONFIGURED_RESPONSE,
  }));
}

/** A pesquisa de locais passa a devolver apenas o local indicado, em vez do Oceanário. */
export async function mockDistantPlace(page: Page, place: DistantPlace) {
  const { autocomplete, details } = DISTANT_PLACES[place];
  await page.route(API_ROUTES.placesAutocomplete, (route) => route.fulfill({ json: autocomplete }));
  await page.route(API_ROUTES.placesDetails, (route) => route.fulfill({ json: details }));
}

export function lisbonStatusWithInterruptions(interruptedLines: LisbonLineName[]) {
  const lineStatuses = Object.fromEntries(LISBON_LINE_NAMES.map((line) => [
    line,
    interruptedLines.includes(line) ? INTERRUPTED_LINE_STATUS : "Ok",
  ]));
  return { resposta: { ...lisbonOperationalStatus.resposta, ...lineStatuses }, codigo: "200" };
}

export function stationExitsNear(latitude: number, longitude: number): StationExit[] {
  return [{
    id: "e2e-saida-principal",
    latitude: latitude + STATION_EXIT_OFFSET_DEGREES,
    longitude: longitude + STATION_EXIT_OFFSET_DEGREES,
    label: "Saída principal",
    ref: "",
    wheelchair: "yes",
    elevator: false,
    source: "station-signage",
  }];
}

function isExternalRequest(url: URL) {
  return !url.protocol.startsWith("data") && !LOCAL_HOSTS.has(url.hostname);
}

function respondToExternalRequest(route: Route) {
  if (route.request().resourceType() === "image") {
    return route.fulfill({ contentType: "image/png", body: TRANSPARENT_PNG });
  }
  return route.abort();
}

function respondToMapRequest(route: Route) {
  const headers = { "Access-Control-Allow-Origin": "*" };
  if (new URL(route.request().url()).pathname.startsWith("/styles/")) {
    return route.fulfill({ headers, json: MAP_STYLE });
  }
  return route.fulfill({ headers, contentType: "application/x-protobuf", body: Buffer.alloc(0) });
}

/** O estilo do mapa 3D deixa de responder, como quando o fornecedor está em baixo. */
export async function mockMapStyleFailure(page: Page) {
  await page.route(MAP_STYLES_URL, (route) => route.fulfill({ status: 500 }));
}

function respondWithStationWaiting(route: Route) {
  const stationCode = decodeURIComponent(new URL(route.request().url()).pathname.split("/").at(-1) ?? "");
  return route.fulfill({ json: WAITING_BY_STATION_CODE[stationCode] ?? EMPTY_WAITING_RESPONSE });
}

function respondWithStationExit(route: Route) {
  const searchParams = new URL(route.request().url()).searchParams;
  const latitude = Number(searchParams.get("lat"));
  const longitude = Number(searchParams.get("lon"));
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return respondServiceUnavailable(route);

  return route.fulfill({ json: stationExitsNear(latitude, longitude) });
}

function respondServiceUnavailable(route: Route) {
  return route.fulfill({ status: 503, json: { error: "Indisponível nos testes e2e." } });
}
