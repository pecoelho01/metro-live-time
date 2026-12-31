import { createDepartureGroups } from "@/app/(metro)/[network]/lib/departures";
import { parseLisbonStatus } from "@/app/(metro)/[network]/lib/status-utils";
import { getNetworkById, getNetworkBySlug, getNetworks } from "@/app/lib/metro/config";
import type { NetworkConfig, NetworkSlug, Station } from "@/app/lib/metro/types";
import { isClosedWaitingPayload, type WaitingPayload } from "@/app/lib/metro/waiting";
import { normalizeText } from "@/app/lib/text";
import {
  cachedInterruptionSummary,
  type CachedInterruptionSummary,
} from "@/server/features/interruptions/interruptions.service";
import {
  lineStatusService,
  type LineStatusService,
} from "@/server/features/line-status/line-status.service";
import { toDirection, toLineStats, toStationMatch } from "@/server/features/mcp/mcp.mapper";
import {
  MAXIMUM_STATION_MATCHES,
  type Direction,
  type GetLineStatsInput,
  type GetLineStatsOutput,
  type GetStationTimesInput,
  type GetStationTimesOutput,
  type LineStats,
  type SearchStationsInput,
  type SearchStationsOutput,
} from "@/server/features/mcp/mcp.schemas";
import { stationsService, type StationsService } from "@/server/features/stations/stations.service";

const MAXIMUM_SUGGESTIONS = 5;
const MINIMUM_SIMILARITY = 0.4;

const ESTIMATE_LIMITATION = "Os tempos estimados não têm em conta perturbações.";
const ALWAYS_ESTIMATED_WARNING =
  `Os tempos desta rede são estimados a partir dos intervalos previstos, não são tempo real. ${ESTIMATE_LIMITATION}`;
const LIVE_UNAVAILABLE_WARNING =
  `A API do Metro não respondeu, por isso não há tempos em tempo real. ${ESTIMATE_LIMITATION}`;
const PARTIALLY_ESTIMATED_WARNING =
  `Há direções sem dados em tempo real, apresentadas com tempos estimados. ${ESTIMATE_LIMITATION}`;
const CLOSED_WARNING = "O Metro de Lisboa indica que a circulação está encerrada. Não há partidas.";
const NO_DEPARTURES_WARNING = "Não há partidas previstas neste momento.";
const STATS_UNAVAILABLE_WARNING = "O estado das linhas e as interrupções não estão disponíveis para esta rede.";
const STATUS_FAILED_WARNING = "Não foi possível obter o estado atual das linhas.";
const HISTORY_FAILED_WARNING = "Não foi possível obter o histórico de interrupções.";

/** Único erro cuja mensagem pode chegar ao cliente MCP. */
export class McpToolError extends Error {}

interface McpServiceDependencies {
  stationsService: Pick<StationsService, "getDepartures">;
  lineStatusService: Pick<LineStatusService, "getStatus">;
  cachedInterruptionSummary: Pick<CachedInterruptionSummary, "getSummary">;
}

interface NetworkStation {
  station: Station;
  network: NetworkConfig;
}

export class McpService {
  constructor(private readonly dependencies: McpServiceDependencies) {}

  searchStations({ query, network }: SearchStationsInput): SearchStationsOutput {
    const key = searchKey(query);
    if (!key) return { stations: [] };

    const stations = networkStations(network)
      .filter(({ station }) => searchKey(station.code) === key || searchKey(station.name).includes(key))
      .sort((left, right) => matchRank(left.station, key) - matchRank(right.station, key))
      .slice(0, MAXIMUM_STATION_MATCHES)
      .map((match) => toStationMatch(match.station, match.network));

    return { stations };
  }

  async getStationTimes(input: GetStationTimesInput, now = new Date()): Promise<GetStationTimesOutput> {
    const { station, network } = resolveStation(input.station, input.network);
    const line = input.line === undefined ? null : resolveStationLine(input.line, station);
    const { payload, hasFailed } = await this.loadDepartures(station, network);
    const directions = createDepartureGroups(payload, station, network, now)
      .filter((group) => !line || group.line === line)
      .map(toDirection);

    return {
      station: { code: station.code, name: station.name, network: network.slug },
      checkedAt: now.toISOString(),
      directions,
      warnings: stationTimesWarnings(network, hasFailed, directions, isClosedWaitingPayload(payload)),
    };
  }

  async getLineStats(input: GetLineStatsInput): Promise<GetLineStatsOutput> {
    const key = input.line === undefined ? null : lineKey(input.line);
    const network = resolveLineNetwork(input.network, key);
    const checkedAt = new Date().toISOString();

    if (network.dataMode !== "live") {
      return { network: network.slug, checkedAt, lines: [], warnings: [STATS_UNAVAILABLE_WARNING] };
    }

    const requestedLines = key === null ? network.statusLines : [resolveStatusLine(key, network)];
    const { lines, warnings } = await this.loadLineStats(requestedLines);

    return { network: network.slug, checkedAt, lines, warnings };
  }

  private async loadDepartures(station: Station, network: NetworkConfig) {
    const unavailable: { payload: WaitingPayload | null; hasFailed: boolean } = {
      payload: null,
      hasFailed: false,
    };
    if (network.dataMode !== "live") return unavailable;

    try {
      return { payload: await this.dependencies.stationsService.getDepartures(station.code), hasFailed: false };
    } catch {
      // A falha chega ao cliente como aviso, sem a mensagem do fornecedor; os tempos passam a estimados.
      return { ...unavailable, hasFailed: true };
    }
  }

  private async loadLineStats(requestedLines: string[]): Promise<{ lines: LineStats[]; warnings: string[] }> {
    const [statusResult, summaryResult] = await Promise.allSettled([
      this.dependencies.lineStatusService.getStatus().then(parseLisbonStatus),
      this.dependencies.cachedInterruptionSummary.getSummary(),
    ]);
    const statuses = statusResult.status === "fulfilled" ? statusResult.value : null;
    const summary = summaryResult.status === "fulfilled" ? summaryResult.value : null;

    if (!statuses && !summary) {
      throw new McpToolError(
        "Não foi possível obter o estado nem o histórico das linhas. Tenta novamente mais tarde.",
      );
    }

    const lines = toLineStats(requestedLines, statuses, summary);
    const warnings = statuses ? missingStatusWarnings(lines) : [STATUS_FAILED_WARNING];
    if (!summary) warnings.push(HISTORY_FAILED_WARNING);

    return { lines, warnings };
  }
}

function searchKey(value: string): string {
  return normalizeText(value).replace(/[^a-z0-9]/g, "");
}

function searchWords(value: string): string[] {
  return normalizeText(value).split(/[^a-z0-9]+/).filter(Boolean);
}

function networkStations(slug: NetworkSlug | undefined): NetworkStation[] {
  return getNetworks()
    .filter((network) => !slug || network.slug === slug)
    .flatMap((network) => network.stations.map((station) => ({ station, network })));
}

function matchRank(station: Station, key: string): number {
  const nameKey = searchKey(station.name);
  if (searchKey(station.code) === key || nameKey === key) return 0;
  return nameKey.startsWith(key) ? 1 : 2;
}

function resolveStation(query: string, slug: NetworkSlug | undefined): NetworkStation {
  const key = searchKey(query);
  const candidates = networkStations(slug);
  const exactMatches = candidates.filter(({ station }) => (
    searchKey(station.code) === key || searchKey(station.name) === key
  ));
  const [match] = exactMatches;

  if (!match) throw unknownStationError(query, key, candidates);

  const isExactCode = searchKey(match.station.code) === key;
  const relatedMatches = slug || isExactCode || exactMatches.length > 1
    ? []
    : matchesInOtherNetwork(query, match.network, candidates);
  const options = [...exactMatches, ...relatedMatches];

  if (options.length > 1) throw ambiguousStationError(query, options);
  return match;
}

/** "Marquês" é o nome exato no Porto, mas também pode referir "Marquês de Pombal", em Lisboa. */
function matchesInOtherNetwork(query: string, network: NetworkConfig, candidates: NetworkStation[]) {
  const queryPhrase = ` ${searchWords(query).join(" ")} `;

  return candidates.filter((candidate) => (
    candidate.network.id !== network.id
    && ` ${searchWords(candidate.station.name).join(" ")} `.includes(queryPhrase)
  ));
}

function describeStation({ station, network }: NetworkStation): string {
  return `${station.name} (network "${network.slug}", código ${station.code})`;
}

function ambiguousStationError(query: string, options: NetworkStation[]): McpToolError {
  return new McpToolError(
    `Há várias estações para "${query}": ${options.map(describeStation).join("; ")}. `
    + "Repete o pedido com o código e a network da estação pretendida.",
  );
}

function unknownStationError(query: string, key: string, candidates: NetworkStation[]): McpToolError {
  const suggestions = similarStations(key, candidates);
  const hint = suggestions.length > 0
    ? `Estações parecidas: ${suggestions.map(describeStation).join("; ")}.`
    : "Usa search_stations para procurar a estação.";

  return new McpToolError(`Não existe uma estação com o nome ou código "${query}". ${hint}`);
}

/** Primeiro os nomes que contêm a pesquisa, ou nela estão contidos; depois os mais parecidos. */
function similarStations(key: string, candidates: NetworkStation[]): NetworkStation[] {
  if (!key) return [];

  return candidates
    .map((candidate) => {
      const nameKey = searchKey(candidate.station.name);
      const isIncluded = nameKey.includes(key) || key.includes(nameKey);

      return { candidate, isIncluded, similarity: diceSimilarity(key, nameKey) };
    })
    .filter(({ isIncluded, similarity }) => isIncluded || similarity >= MINIMUM_SIMILARITY)
    .sort((left, right) => (
      Number(right.isIncluded) - Number(left.isIncluded) || right.similarity - left.similarity
    ))
    .slice(0, MAXIMUM_SUGGESTIONS)
    .map(({ candidate }) => candidate);
}

function bigrams(text: string): string[] {
  return Array.from({ length: Math.max(0, text.length - 1) }, (_, index) => text.slice(index, index + 2));
}

/** Coeficiente de Dice sobre pares de letras: 0 sem pares em comum, 1 com os mesmos pares. */
function diceSimilarity(left: string, right: string): number {
  const leftBigrams = bigrams(left);
  const remainingBigrams = bigrams(right);
  const totalBigrams = leftBigrams.length + remainingBigrams.length;
  let sharedBigrams = 0;

  for (const bigram of leftBigrams) {
    const index = remainingBigrams.indexOf(bigram);
    if (index < 0) continue;

    remainingBigrams.splice(index, 1);
    sharedBigrams += 1;
  }

  return totalBigrams === 0 ? 0 : (2 * sharedBigrams) / totalBigrams;
}

/** Aceita "Azul" e "Linha Azul". */
function lineKey(value: string): string {
  return searchKey(value).replace(/^linha/, "");
}

function findLine(lines: string[], key: string): string | undefined {
  return lines.find((line) => searchKey(line) === key);
}

function resolveStationLine(value: string, station: Station): string {
  const line = findLine(station.lines, lineKey(value));
  if (!line) {
    throw new McpToolError(
      `A linha "${value}" não serve a estação ${station.name}. Linhas disponíveis: ${station.lines.join(", ")}.`,
    );
  }
  return line;
}

function resolveLineNetwork(slug: NetworkSlug | undefined, key: string | null): NetworkConfig {
  const requestedNetwork = slug ? getNetworkBySlug(slug) : null;
  if (requestedNetwork) return requestedNetwork;

  const networkWithLine = key === null
    ? undefined
    : getNetworks().find((network) => findLine(network.statusLines, key));

  return networkWithLine ?? getNetworkById("lisbon");
}

function resolveStatusLine(key: string, network: NetworkConfig): string {
  const line = findLine(network.statusLines, key);
  if (!line) {
    throw new McpToolError(`Linha desconhecida. Linhas válidas: ${network.statusLines.join(", ")}.`);
  }
  return line;
}

function stationTimesWarnings(network: NetworkConfig, hasFailed: boolean, directions: Direction[], isClosed: boolean) {
  if (isClosed) return [CLOSED_WARNING];

  const warnings: string[] = [];
  const hasEstimates = directions.some((direction) => direction.source === "estimated");

  if (network.dataMode !== "live") {
    warnings.push(ALWAYS_ESTIMATED_WARNING);
  } else if (hasFailed) {
    warnings.push(LIVE_UNAVAILABLE_WARNING);
  } else if (hasEstimates) {
    warnings.push(PARTIALLY_ESTIMATED_WARNING);
  }
  if (directions.length === 0) warnings.push(NO_DEPARTURES_WARNING);

  return warnings;
}

function missingStatusWarnings(lines: LineStats[]): string[] {
  return lines
    .filter((lineStats) => lineStats.status === null)
    .map((lineStats) => `Sem dados sobre o estado atual da linha ${lineStats.line}.`);
}

export const mcpService = new McpService({
  stationsService,
  lineStatusService,
  cachedInterruptionSummary,
});
