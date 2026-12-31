import { normalizeText } from "@/app/lib/text";
import {
  destinationLineOptions,
  destinationLines,
  destinationNames,
} from "@/app/lib/metro/lisbon/data";
import { lisbonServiceClock, upcomingDepartures } from "@/app/lib/metro/timetable";
import type { NetworkConfig, Station, Timetable } from "@/app/lib/metro/types";
import { isClosedWaitingPayload, isWaitingPayload } from "@/app/lib/metro/waiting";
import { isRecord } from "@/app/lib/records";

const SERVICE_START_MINUTES = 6 * 60 + 30;
const SERVICE_END_MINUTES = 25 * 60 + 5;
const BETWEEN_STATIONS_SECONDS = 105;
export const DEFAULT_HEADWAY_MINUTES = 9;
const MAXIMUM_TRAINS_PER_GROUP = 3;

const LISBON_LINE_ALIASES: Record<string, string> = {
  am: "Amarela",
  amarela: "Amarela",
  yellow: "Amarela",
  az: "Azul",
  azul: "Azul",
  blue: "Azul",
  vd: "Verde",
  vr: "Verde",
  verde: "Verde",
  green: "Verde",
  vm: "Vermelha",
  vermelha: "Vermelha",
  red: "Vermelha",
};
const PORTO_LINE_CODES = ["a", "b", "bx", "c", "d", "e", "f"];

type DataRecord = Record<string, unknown>;

export interface Departure {
  destination: string;
  destinationCode: string;
  directionDestinationCode: string;
  line: string;
  vehicleId: string;
  seconds: number | null;
  minutes: number | null;
  time: string | null;
  source: "live" | "estimated";
}

export interface DepartureGroup {
  directionKey: string;
  line: string;
  destination: string;
  source: "live" | "estimated";
  trains: Departure[];
}

export function payloadRecords(payload: unknown): DataRecord[] {
  if (Array.isArray(payload)) return payload.filter(isRecord);
  return isWaitingPayload(payload) ? payload.resposta : [];
}

function getField(record: DataRecord, names: string[]): unknown {
  return Object.entries(record).find(([key]) => names.includes(normalizeText(key)))?.[1];
}

function parseMinutes(value: unknown): number | null {
  if (value == null) return null;
  if (typeof value === "number") return value;
  const match = String(value).trim().match(/(\d+)/);
  if (!match) return null;
  const amount = Number(match[1]);
  return amount > 90 ? Math.ceil(amount / 60) : amount;
}

function parseArrivalSeconds(value: unknown): number | null {
  // Um texto vazio seria convertido em zero e apresentado como "Agora".
  if (String(value).trim() === "") return null;
  const seconds = Number(value);
  return Number.isFinite(seconds) ? Math.max(0, Math.round(seconds)) : null;
}

function formatApiTimestamp(value: unknown): string | null {
  const text = String(value ?? "");
  return /^\d{14}$/.test(text) ? `${text.slice(8, 10)}:${text.slice(10, 12)}` : null;
}

function destinationLabel(value: unknown, network: NetworkConfig): string {
  const key = String(value ?? "");
  const stationName = network.stations.find((station) => station.code === key)?.name;
  return destinationNames[key] || stationName || (key ? `Destino ${key}` : "Destino");
}

function resolveDestinationCode(value: unknown, network: NetworkConfig): string {
  const key = String(value ?? "").trim();
  if (!key) return "";
  if (network.stations.some((station) => station.code === key)) return key;

  const normalizedValues = [key, destinationLabel(key, network)].map(normalizeText);
  return network.stations.find((station) => normalizedValues.includes(normalizeText(station.name)))?.code || key;
}

function normalizeLine(value: unknown, network: NetworkConfig): string {
  const text = normalizeText(value);

  if (LISBON_LINE_ALIASES[text]) return LISBON_LINE_ALIASES[text];
  if (PORTO_LINE_CODES.includes(text)) {
    return text === "bx" ? "Bx" : text.toUpperCase();
  }
  return Object.keys(network.lineClass).find((line) => normalizeText(line) === text) || "";
}

function lineFromDestination(value: unknown, station: Station, apiLine: unknown, network: NetworkConfig): string {
  const normalizedApiLine = normalizeLine(apiLine, network);
  if (normalizedApiLine) return normalizedApiLine;

  const key = String(value ?? "");
  const options = destinationLineOptions[key]
    || (destinationLines[key]
      ? [destinationLines[key]]
      : []);

  return station.lines.find((line) => options.includes(line)) || options[0] || station.lines[0] || "";
}

export function directionSide(
  line: string,
  stationCode: string,
  destinationCode: string,
  network: NetworkConfig,
): "toward-start" | "toward-end" | "" {
  const route = network.lineRoutes[line] || [];
  const stationIndex = route.indexOf(stationCode);
  const destinationIndex = route.indexOf(destinationCode);
  const hasKnownDirection = (
    route.length > 0
    && stationIndex >= 0
    && destinationIndex >= 0
    && stationIndex !== destinationIndex
  );
  if (!hasKnownDirection) {
    return "";
  }

  return destinationIndex < stationIndex ? "toward-start" : "toward-end";
}

function canonicalDestination(
  line: string,
  stationCode: string,
  destinationCode: string,
  network: NetworkConfig,
): string {
  const route = network.lineRoutes[line] || [];
  const terminals = network.lineTerminals[line] || [];
  if (!route.length || terminals.includes(destinationCode)) {
    return destinationCode;
  }

  const side = directionSide(line, stationCode, destinationCode, network);
  if (!side) {
    return destinationCode;
  }

  const terminal = side === "toward-start" ? route[0] : route.at(-1);
  return terminal && terminals.includes(terminal) ? terminal : destinationCode;
}

function expandDeparture(
  record: DataRecord,
  station: Station,
  network: NetworkConfig,
): Departure[] {
  const rawDestination = getField(record, ["destino", "destination", "sentido", "direcao", "direccao"]);
  const line = lineFromDestination(rawDestination, station, getField(record, ["linha", "line"]), network);
  const predictions = getArrivalPredictions(record);

  if (predictions.length > 0) {
    return predictions.flatMap((prediction) => {
      const seconds = parseArrivalSeconds(prediction.arrival);
      if (seconds == null) return [];

      return [{
        ...describeDestination(prediction.destination || rawDestination, line, station, network),
        line,
        vehicleId: String(prediction.vehicleId ?? ""),
        seconds,
        minutes: null,
        time: formatApiTimestamp(getField(record, ["hora"])),
        source: "live" as const,
      }];
    });
  }

  // Formato antigo da API: um único comboio por registo, com o tempo em minutos.
  const waitingTime = getField(record, ["tempoespera", "tempo", "minutos", "minutes", "temporestante"]);
  const minutes = parseMinutes(waitingTime);
  if (minutes == null) return [];

  const arrivalTime = getField(record, ["hora", "horachegada", "previsao", "previsto", "arrival"]);
  return [{
    ...describeDestination(rawDestination, line, station, network),
    line,
    vehicleId: String(getField(record, ["comboio", "train", "vehicle", "vehicleid"]) ?? ""),
    seconds: null,
    minutes,
    time: String(arrivalTime ?? "") || null,
    source: "live",
  }];
}

function describeDestination(
  destinationValue: unknown,
  line: string,
  station: Station,
  network: NetworkConfig,
): Pick<Departure, "destination" | "destinationCode" | "directionDestinationCode"> {
  const destinationCode = resolveDestinationCode(destinationValue, network);
  return {
    destination: destinationLabel(destinationValue, network),
    destinationCode,
    directionDestinationCode: canonicalDestination(line, station.code, destinationCode, network),
  };
}

function getArrivalPredictions(record: DataRecord) {
  return [
    {
      arrival: getField(record, ["tempochegada1"]),
      vehicleId: getField(record, ["comboio", "train", "vehicle", "vehicleid"]),
      destination: getField(record, ["destino1", "destination1"]),
    },
    {
      arrival: getField(record, ["tempochegada2"]),
      vehicleId: getField(record, ["comboio2", "train2", "vehicle2", "vehicleid2"]),
      destination: getField(record, ["destino2", "destination2"]),
    },
    {
      arrival: getField(record, ["tempochegada3"]),
      vehicleId: getField(record, ["comboio3", "train3", "vehicle3", "vehicleid3"]),
      destination: getField(record, ["destino3", "destination3"]),
    },
  ].filter((prediction) => prediction.arrival != null);
}

function isReachableDirection(
  line: string,
  stationCode: string,
  destinationCode: string,
  network: NetworkConfig,
): boolean {
  const route = network.lineRoutes[line] || [];
  const stationIndex = route.indexOf(stationCode);
  const destinationIndex = route.indexOf(destinationCode);
  const cannotDetermineDirection = (
    !line
    || !stationCode
    || !destinationCode
    || !route.length
    || stationIndex < 0
    || destinationIndex < 0
  );
  if (cannotDetermineDirection) {
    return true;
  }
  if (stationIndex === destinationIndex) {
    return false;
  }

  const originIndex = destinationIndex === 0 ? route.length - 1 : 0;
  if (destinationIndex > originIndex && stationIndex > destinationIndex) {
    return false;
  }
  if (destinationIndex < originIndex && stationIndex < destinationIndex) {
    return false;
  }

  return true;
}

export function expectedDepartureGroupCount(station: Station, network: NetworkConfig): number {
  const reachableDirections = station.lines.flatMap((line) => (
    (network.lineTerminals[line] || []).filter((destinationCode) => (
      isReachableDirection(line, station.code, destinationCode, network)
    ))
  ));

  return Math.max(reachableDirections.length, 1);
}

function minutesSinceServiceDay(date: Date): number {
  return lisbonServiceClock(date).seconds / 60;
}

/** Um comboio serve um troço quando termina na última estação dele ou mais à frente. */
export function isTrainReaching(
  line: string,
  originCode: string,
  targetCode: string,
  trainDestinationCode: string,
  network: NetworkConfig,
): boolean {
  // Um destino desconhecido não tem sentido na linha e é excluído: não há garantia de que lá chegue.
  return trainDestinationCode === targetCode
    || directionSide(line, targetCode, trainDestinationCode, network) === directionSide(line, originCode, targetCode, network);
}

export interface ArrivalQuery {
  line: string;
  station: Station;
  /** Terminal que identifica o sentido. */
  destinationCode: string;
  network: NetworkConfig;
  now: Date;
  /** Exclui os comboios que terminam antes desta estação. */
  segmentEndCode?: string;
}

interface EstimatedArrival {
  seconds: number;
  destinationCode: string;
}

/** Próximos comboios do sentido segundo o horário oficial, incluindo os que terminam a meio da linha. */
function timetableArrivals(timetable: Timetable, query: ArrivalQuery): EstimatedArrival[] {
  const { line, station, destinationCode, network, now, segmentEndCode } = query;
  const side = directionSide(line, station.code, destinationCode, network);
  const { nowSeconds, departures } = upcomingDepartures(timetable, line, station.code, now);

  return departures
    .filter((departure) => (
      directionSide(line, station.code, departure.destinationCode, network) === side
      && (!segmentEndCode || isTrainReaching(line, station.code, segmentEndCode, departure.destinationCode, network))
    ))
    .slice(0, MAXIMUM_TRAINS_PER_GROUP)
    .map((departure) => ({ seconds: departure.time - nowSeconds, destinationCode: departure.destinationCode }));
}

/** Sem horário oficial, os comboios saem do terminal ao intervalo fixo da linha. */
function headwayArrivals({ line, station, destinationCode, network, now }: ArrivalQuery): EstimatedArrival[] {
  const route = network.lineRoutes[line] || [];
  const stationIndex = route.indexOf(station.code);
  const originIndex = route.indexOf(destinationCode) === 0 ? route.length - 1 : 0;
  const headwaySeconds = (network.lineHeadwayMinutes[line] || DEFAULT_HEADWAY_MINUTES) * 60;
  const offsetSeconds = Math.abs(stationIndex - originIndex) * BETWEEN_STATIONS_SECONDS;
  const nowSeconds = lisbonServiceClock(now).seconds;
  const arrivals: EstimatedArrival[] = [];

  for (
    let departure = SERVICE_START_MINUTES * 60;
    departure <= SERVICE_END_MINUTES * 60 && arrivals.length < MAXIMUM_TRAINS_PER_GROUP;
    departure += headwaySeconds
  ) {
    const seconds = departure + offsetSeconds - nowSeconds;
    if (seconds >= 0) arrivals.push({ seconds, destinationCode });
  }

  return arrivals;
}

function estimateArrivals(query: ArrivalQuery): Departure[] {
  const { line, station, destinationCode, network } = query;
  const route = network.lineRoutes[line] || [];
  const cannotEstimate = (
    !isReachableDirection(line, station.code, destinationCode, network)
    || !route.includes(station.code)
    || !route.includes(destinationCode)
  );
  if (cannotEstimate) {
    return [];
  }

  const arrivals = network.timetable ? timetableArrivals(network.timetable, query) : headwayArrivals(query);
  return arrivals.map((arrival) => ({
    destination: destinationLabel(arrival.destinationCode, network),
    destinationCode: arrival.destinationCode,
    directionDestinationCode: destinationCode,
    line,
    vehicleId: "",
    seconds: arrival.seconds,
    minutes: null,
    time: null,
    source: "estimated",
  }));
}

/** Entre as 03:00 e a primeira partida dos terminais, o serviço do dia ainda não começou. */
export function hasServiceStarted(now: Date): boolean {
  return minutesSinceServiceDay(now) >= SERVICE_START_MINUTES;
}

/** Indica se a hora está dentro do serviço, encurtado em `marginMinutes` na abertura e no fecho. */
export function isWithinServiceHours(now: Date, marginMinutes: number): boolean {
  const minutes = minutesSinceServiceDay(now);
  return minutes >= SERVICE_START_MINUTES + marginMinutes && minutes <= SERVICE_END_MINUTES - marginMinutes;
}

/** O metro está fechado numa estação antes da abertura ou quando nenhuma linha tem mais comboios nela. */
export function isMetroClosed(station: Station, network: NetworkConfig, now: Date): boolean {
  return !hasServiceStarted(now) || createDepartureGroups([], station, network, now).length === 0;
}

/** Segundos até aos próximos comboios segundo o horário; vazio quando já não há comboios. */
export function estimateWaitSeconds(query: ArrivalQuery): number[] {
  return estimateArrivals(query)
    .flatMap((arrival) => (arrival.seconds == null ? [] : [arrival.seconds]));
}

function directionKey(departure: Departure, station: Station, network: NetworkConfig): string {
  const destinationCode = departure.directionDestinationCode || departure.destinationCode;
  const side = directionSide(departure.line, station.code, destinationCode, network);
  return side ? `${departure.line} ${side}` : `${departure.line} ${normalizeText(departure.destination)}`;
}

const UNKNOWN_WAIT_SORT_VALUE = 99_999;

export function createDepartureGroups(
  payload: unknown,
  station: Station,
  network: NetworkConfig,
  now = new Date(),
): DepartureGroup[] {
  // Com a circulação encerrada não há partidas, nem estimadas pelo horário.
  if (isClosedWaitingPayload(payload)) return [];

  const departuresByDirection = new Map<string, Departure[]>();
  const liveDepartures = payloadRecords(payload)
    .flatMap((record) => expandDeparture(record, station, network))
    .filter((departure) => isReachableDirection(
      departure.line,
      station.code,
      departure.directionDestinationCode || departure.destinationCode,
      network,
    ));

  for (const departure of liveDepartures) {
    const key = directionKey(departure, station, network);
    departuresByDirection.set(key, [...(departuresByDirection.get(key) || []), departure]);
  }

  addMissingEstimatedDirections(departuresByDirection, station, network, now);

  return [...departuresByDirection.entries()].map(
    ([groupDirectionKey, departures]) => createDepartureGroup(groupDirectionKey, departures),
  );
}

/** Completa com horários estimados as direções que não receberam tempos em tempo real. */
function addMissingEstimatedDirections(
  departuresByDirection: Map<string, Departure[]>,
  station: Station,
  network: NetworkConfig,
  now: Date,
) {
  for (const line of station.lines) {
    for (const destinationCode of network.lineTerminals[line] || []) {
      if (!isReachableDirection(line, station.code, destinationCode, network)) continue;

      const estimatedArrivals = estimateArrivals({ line, station, destinationCode, network, now });
      if (estimatedArrivals.length === 0) continue;

      const key = directionKey(estimatedArrivals[0], station, network);
      if (!departuresByDirection.has(key)) departuresByDirection.set(key, estimatedArrivals);
    }
  }
}

function createDepartureGroup(groupDirectionKey: string, departures: Departure[]): DepartureGroup {
  const nextTrains = departures
    .sort((left, right) => waitSortValue(left) - waitSortValue(right))
    .slice(0, MAXIMUM_TRAINS_PER_GROUP);
  const destinations = [...new Set(nextTrains.map((departure) => departure.destination).filter(Boolean))];

  return {
    directionKey: groupDirectionKey,
    line: nextTrains[0]?.line || "",
    destination: destinations.join(" / ") || "Destino",
    source: nextTrains.some((departure) => departure.source === "live") ? "live" : "estimated",
    trains: nextTrains,
  };
}

function waitSortValue(departure: Departure): number {
  return departure.seconds ?? departure.minutes ?? UNKNOWN_WAIT_SORT_VALUE;
}

export function formatWait(departure: Pick<Departure, "seconds" | "minutes" | "time">): string {
  if (departure.seconds === 0 || departure.minutes === 0) return "Agora";
  if (departure.seconds != null) {
    const minutes = Math.floor(departure.seconds / 60);
    const seconds = departure.seconds % 60;
    return minutes === 0
      ? `${seconds}s`
      : `${minutes}m ${String(seconds).padStart(2, "0")}s`;
  }
  if (departure.minutes != null) return `${departure.minutes}m`;
  return departure.time || "–";
}

export function waitColorClass(departure: Departure): string {
  const seconds = departure.seconds ?? (departure.minutes != null ? departure.minutes * 60 : null);
  if (seconds == null || seconds > 5 * 60) return "";
  return seconds >= 3 * 60 ? "soon" : "now";
}

export function liveMapTrainId(
  departure: Departure,
  station: Station,
  network: NetworkConfig,
): string {
  const destinationCode = departure.directionDestinationCode || departure.destinationCode;
  const side = directionSide(departure.line, station.code, destinationCode, network);
  if (!departure.line || !side || !destinationCode || !departure.vehicleId) return "";
  return `${departure.line}|${side}|${destinationCode}|${departure.vehicleId}`;
}
