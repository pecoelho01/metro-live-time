import type { Page, Route } from "@playwright/test";
import lisbonElevators from "./data/lisboa/elevators.json";
import lisbonInterruptions from "./data/lisboa/interruptions.json";
import placesAutocomplete from "./data/lisboa/places-autocomplete.json";
import placesDetails from "./data/lisboa/places-details.json";
import lisbonOperationalStatus from "./data/lisboa/status-operational.json";
import marquesDePombalWaiting from "./data/lisboa/waiting-marques-de-pombal.json";

/** Valores em minúsculas, como a API do Metro de Lisboa os devolve por linha. */
export type LisbonLineName = "amarela" | "azul" | "verde" | "vermelha";

const LISBON_LINE_NAMES: LisbonLineName[] = ["amarela", "azul", "verde", "vermelha"];
const INTERRUPTED_LINE_STATUS = "Circulação interrompida";
// O mapa pede /api/waiting/ALL; os comboios de Marquês de Pombal chegam para o desenhar.
const WAITING_BY_STATION_CODE: Record<string, unknown> = { MP: marquesDePombalWaiting, ALL: marquesDePombalWaiting };
const EMPTY_WAITING_RESPONSE = { resposta: [], codigo: "200" };
// Desvio pequeno para a saída ficar a poucos metros do centro da estação.
const STATION_EXIT_OFFSET_DEGREES = 0.0004;
const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost"]);
// PNG transparente de 1 × 1 px: os mosaicos externos do mapa ficam vazios em vez de aparecerem como imagens
// partidas (o WebKit desenha um "?"), o que tornaria as capturas feias e dependentes do browser.
const TRANSPARENT_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

/**
 * Responde a todos os pedidos para /api/* com dados fixos e bloqueia pedidos externos (Google Maps, fontes),
 * para os testes não dependerem da rede nem de segredos. As rotas registadas depois têm prioridade,
 * por isso cada teste pode sobrepor uma resposta.
 */
export async function mockMetroApi(page: Page) {
  await page.route(isExternalRequest, respondToExternalRequest);
  await page.route("**/api/**", respondServiceUnavailable);
  await page.route("**/api/status", (route) => route.fulfill({ json: lisbonOperationalStatus }));
  await page.route("**/api/waiting/*", respondWithStationWaiting);
  await page.route("**/api/elevators", (route) => route.fulfill({ json: lisbonElevators }));
  await page.route("**/api/interruptions", (route) => route.fulfill({ json: lisbonInterruptions }));
  await page.route("**/api/station-exits?*", respondWithStationExit);
  await page.route("**/api/places/autocomplete", (route) => route.fulfill({ json: placesAutocomplete }));
  await page.route("**/api/places/details", (route) => route.fulfill({ json: placesDetails }));
}

export async function mockInterruptedLines(page: Page, interruptedLines: LisbonLineName[]) {
  const lineStatuses = Object.fromEntries(LISBON_LINE_NAMES.map((line) => [
    line,
    interruptedLines.includes(line) ? INTERRUPTED_LINE_STATUS : "Ok",
  ]));
  const statusResponse = { resposta: { ...lisbonOperationalStatus.resposta, ...lineStatuses }, codigo: "200" };

  await page.route("**/api/status", (route) => route.fulfill({ json: statusResponse }));
}

export async function mockWaitingFailure(page: Page) {
  await page.route("**/api/waiting/*", respondServiceUnavailable);
}

export async function mockNetworkStatusFailure(page: Page) {
  await page.route("**/api/status", respondServiceUnavailable);
}

/** Simula o servidor sem GOOGLE_MAPS_API_KEY, como acontece em desenvolvimento sem segredos. */
export async function mockPlacesNotConfigured(page: Page) {
  await page.route("**/api/places/autocomplete", (route) => route.fulfill({
    status: 503,
    json: { error: "places_not_configured" },
  }));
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

function respondWithStationWaiting(route: Route) {
  const stationCode = decodeURIComponent(new URL(route.request().url()).pathname.split("/").at(-1) ?? "");
  return route.fulfill({ json: WAITING_BY_STATION_CODE[stationCode] ?? EMPTY_WAITING_RESPONSE });
}

function respondWithStationExit(route: Route) {
  const searchParams = new URL(route.request().url()).searchParams;
  const latitude = Number(searchParams.get("lat"));
  const longitude = Number(searchParams.get("lon"));
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return respondServiceUnavailable(route);

  return route.fulfill({
    json: [{
      id: "e2e-saida-principal",
      latitude: latitude + STATION_EXIT_OFFSET_DEGREES,
      longitude: longitude + STATION_EXIT_OFFSET_DEGREES,
      label: "Saída principal",
      ref: "",
      wheelchair: "yes",
      elevator: false,
      source: "station-signage",
    }],
  });
}

function respondServiceUnavailable(route: Route) {
  return route.fulfill({ status: 503, json: { error: "Indisponível nos testes e2e." } });
}
