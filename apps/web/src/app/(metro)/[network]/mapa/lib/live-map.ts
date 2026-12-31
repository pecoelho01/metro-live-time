import { directionSide } from "@/app/(metro)/[network]/lib/departures";
import type { ProjectedPoint } from "@/app/(metro)/[network]/mapa/lib/map-projection";
import type { Track } from "@/app/(metro)/[network]/mapa/lib/track-geometry";
import { normalizeText } from "@/app/lib/text";
import {
  destinationLineOptions,
  destinationLines,
  destinationNames,
} from "@/app/lib/metro/lisbon/data";
import type { NetworkConfig, Station } from "@/app/lib/metro/types";
import { isRecord } from "@/app/lib/records";

export const BETWEEN_STATIONS_SECONDS = 105;
export const STATION_DWELL_SECONDS = 20;
const GLIDE_DURATION_MS = 5_000;

type DataRecord = Record<string, unknown>;

interface TrainSample {
  seconds: number;
  stationCode: string;
  stationIndex: number;
}

interface GroupedTrain {
  id: string;
  /** Uma viagem do veículo: linha, sentido, terminal e veículo. */
  tripKey: string;
  vehicleId: string;
  line: string;
  route: string[];
  direction: string;
  directionSign: 1 | -1;
  destinationCode: string;
  samples: TrainSample[];
}

/** Posições em estações: índice fracionário na rota. */
export type PositionCorrection =
  | { kind: "wait"; from: number }
  | { kind: "glide"; gap: number; startedAt: number };

export interface LiveTrain {
  id: string;
  vehicleId: string;
  line: string;
  route: string[];
  direction: string;
  directionSign: 1 | -1;
  destinationCode: string;
  stationCode: string;
  anchorStationIndex: number;
  anchorArrivalAt: number;
  seconds: number;
  /** Previsões reais da viagem atual, uma por estação, por ordem de `stationIndex`. */
  predictions: Array<{ stationIndex: number; arrivalAt: number }>;
  correction: PositionCorrection | null;
  /** Resposta desde a qual se conta a falta deste comboio nos dados. */
  missingSince: number | null;
  /** Primeira de várias respostas seguidas com o sentido contrário ao mostrado. */
  oppositeSince: number | null;
}

export interface LiveTrainPosition extends ProjectedPoint {
  angle: number;
  nextStationCode: string;
  stopped: boolean;
}

export interface LiveTrainProgress {
  fromIndex: number;
  /** Índice da estação seguinte; sai da rota quando o comboio está parado no terminal. */
  toIndex: number;
  /** De 0 (estação de origem) a 1 (estação seguinte). */
  progress: number;
  stopped: boolean;
}

export interface LiveTrainTrackPosition {
  /** Metros desde o início do traçado da linha. */
  distance: number;
  /** 1 quando o comboio avança no sentido do traçado. */
  direction: 1 | -1;
}

export function liveTrainsFromPayload(
  payload: unknown,
  network: NetworkConfig,
  options: { fetchedAt?: number } = {},
): LiveTrain[] {
  const fetchedAt = options.fetchedAt ?? Date.now();
  const trains = new Map<string, GroupedTrain>();

  for (const record of recordsFromPayload(payload)) {
    const station = findRecordStation(record, network);
    if (!station) {
      continue;
    }

    for (const prediction of recordPredictions(record)) {
      const train = createGroupedTrain(prediction, record, station, network);
      if (!train) {
        continue;
      }

      const existingTrain = trains.get(train.tripKey);
      if (existingTrain) {
        existingTrain.samples.push(...train.samples);
      } else {
        trains.set(train.tripKey, train);
      }
    }
  }

  return currentTrips([...trains.values()])
    .map((train) => finalizeTrain(train, fetchedAt))
    .sort((left, right) => (
      network.statusLines.indexOf(left.line)
      - network.statusLines.indexOf(right.line)
      || left.anchorArrivalAt - right.anchorArrivalAt
    ));
}

/**
 * Converte o comboio indicado no endereço (`linha|lado|terminal|veículo`, de `liveMapTrainId`) no `id` usado no
 * mapa; devolve "" se não tiver esse formato. Um link para a viagem de regresso segue o mesmo veículo na atual.
 */
export function liveTrainIdFromLink(link: string): string {
  const parts = link.split("|");
  const [line, , , vehicleId] = parts;

  return parts.length === 4 && line && vehicleId ? liveTrainId(line, vehicleId) : "";
}

export function liveTrainProgress(train: LiveTrain, now = Date.now()): LiveTrainProgress | null {
  const estimate = estimatedProgress(train, now);
  if (!estimate) {
    return null;
  }

  const correctedPosition = correctedRoutePosition(train, indexPosition(estimate), now);
  return correctedPosition === null ? estimate : progressAtPosition(train, correctedPosition);
}

/** Posição mostrada, em estações: a estimativa com a correção ainda ativa. */
export function liveTrainRoutePosition(train: LiveTrain, now: number): number | null {
  const progress = liveTrainProgress(train, now);
  return progress ? indexPosition(progress) : null;
}

export function liveTrainPosition(
  train: LiveTrain,
  projection: Record<string, ProjectedPoint>,
  now = Date.now(),
): LiveTrainPosition | null {
  const progress = liveTrainProgress(train, now);
  if (!progress) {
    return null;
  }

  return progress.stopped
    ? stationPosition(train, progress.fromIndex, projection)
    : betweenStationsPosition(train, progress, projection);
}

export function liveTrainTrackPosition(
  train: LiveTrain,
  track: Track,
  now = Date.now(),
): LiveTrainTrackPosition | null {
  const progress = liveTrainProgress(train, now);
  if (!progress) {
    return null;
  }

  const from = track.stopDistances[train.route[progress.fromIndex]];
  const to = progress.stopped ? from : track.stopDistances[train.route[progress.toIndex]];
  if (from === undefined || to === undefined) {
    return null;
  }

  return { distance: from + (to - from) * progress.progress, direction: train.directionSign };
}

function recordsFromPayload(payload: unknown): DataRecord[] {
  if (Array.isArray(payload)) {
    return payload.filter(isRecord);
  }
  if (!isRecord(payload)) {
    return [];
  }
  if (Array.isArray(payload.resposta)) {
    return payload.resposta.filter(isRecord);
  }
  if (Array.isArray(payload.response)) {
    return payload.response.filter(isRecord);
  }
  return [];
}

function findRecordStation(record: DataRecord, network: NetworkConfig): Station | null {
  const stationCode = String(
    field(record, ["stop_id", "stopid", "estacao", "station"]) ?? "",
  ).toUpperCase();

  return network.stations.find((station) => station.code === stationCode) ?? null;
}

function recordPredictions(record: DataRecord) {
  return [1, 2, 3].flatMap((position) => {
    const suffix = position === 1 ? "" : String(position);
    const seconds = Number(field(record, [
      `tempochegada${position}`,
      `tempo${suffix}`,
      `seconds${suffix}`,
    ]));
    const vehicleId = String(field(record, [
      position === 1 ? "comboio" : `comboio${position}`,
      position === 1 ? "train" : `train${position}`,
      position === 1 ? "vehicle" : `vehicle${position}`,
      position === 1 ? "vehicleid" : `vehicleid${position}`,
    ]) ?? "").trim();
    const destination = field(record, [
      position === 1 ? "destino" : `destino${position}`,
      position === 1 ? "destination" : `destination${position}`,
    ]) ?? field(record, ["destino", "destination", "sentido"]);

    if (!vehicleId || !Number.isFinite(seconds)) {
      return [];
    }

    return [{ vehicleId, seconds: Math.max(0, seconds), destination }];
  });
}

function createGroupedTrain(
  prediction: ReturnType<typeof recordPredictions>[number],
  record: DataRecord,
  station: Station,
  network: NetworkConfig,
): GroupedTrain | null {
  const destinationValue = prediction.destination;
  const line = resolveLine(field(record, ["linha", "line"]), destinationValue, station, network);
  const route = network.lineRoutes[line] || [];
  const stationIndex = route.indexOf(station.code);
  const destinationStationCode = resolveDestinationStationCode(destinationValue, network);
  const side = directionSide(line, station.code, destinationStationCode, network);

  if (!line || !route.length || stationIndex < 0 || !side) {
    return null;
  }

  const terminalCode = side === "toward-end" ? route.at(-1) : route[0];
  if (!terminalCode) {
    return null;
  }

  return {
    id: liveTrainId(line, prediction.vehicleId),
    tripKey: `${line}|${side}|${terminalCode}|${prediction.vehicleId}`,
    vehicleId: prediction.vehicleId,
    line,
    route,
    direction: destinationLabel(destinationValue, network),
    directionSign: side === "toward-end" ? 1 : -1,
    destinationCode: terminalCode,
    samples: [{ seconds: prediction.seconds, stationCode: station.code, stationIndex }],
  };
}

/** Sem o sentido, para o comboio que inverte a marcha no terminal continuar a ser o mesmo marcador e seleção. */
function liveTrainId(line: string, vehicleId: string): string {
  return `${line}|${vehicleId}`;
}

/** A API prevê também a viagem de regresso: de cada veículo só conta a viagem com a previsão mais próxima. */
function currentTrips(trips: GroupedTrain[]): GroupedTrain[] {
  const currentTripsById = new Map<string, GroupedTrain>();
  for (const trip of trips) {
    const currentTrip = currentTripsById.get(trip.id);
    if (!currentTrip || secondsToNextStation(trip) < secondsToNextStation(currentTrip)) {
      currentTripsById.set(trip.id, trip);
    }
  }

  return [...currentTripsById.values()];
}

function secondsToNextStation(train: GroupedTrain): number {
  return Math.min(...train.samples.map((sample) => sample.seconds));
}

/** A posição parte da previsão mais próxima: recuar de uma mais distante, com durações fixas, saltava paragens. */
function finalizeTrain(train: GroupedTrain, fetchedAt: number): LiveTrain {
  const anchor = train.samples
    .slice()
    .sort((left, right) => left.seconds - right.seconds)[0];

  return {
    id: train.id,
    vehicleId: train.vehicleId,
    line: train.line,
    route: train.route,
    direction: train.direction,
    directionSign: train.directionSign,
    destinationCode: train.destinationCode,
    stationCode: anchor.stationCode,
    anchorStationIndex: anchor.stationIndex,
    anchorArrivalAt: fetchedAt + anchor.seconds * 1_000,
    seconds: secondsToNextStation(train),
    predictions: tripPredictions(train.samples, fetchedAt),
    correction: null,
    missingSince: null,
    oppositeSince: null,
  };
}

/** Com várias previsões para a mesma estação, conta a mais próxima. */
function tripPredictions(samples: TrainSample[], fetchedAt: number): LiveTrain["predictions"] {
  const secondsByStation = new Map<number, number>();
  for (const { stationIndex, seconds } of samples) {
    secondsByStation.set(stationIndex, Math.min(seconds, secondsByStation.get(stationIndex) ?? seconds));
  }

  return [...secondsByStation]
    .sort(([left], [right]) => left - right)
    .map(([stationIndex, seconds]) => ({ stationIndex, arrivalAt: fetchedAt + seconds * 1_000 }));
}

function field(record: DataRecord, names: string[]): unknown {
  return Object.entries(record).find(([key]) => names.includes(normalizeText(key)))?.[1];
}

function resolveLine(
  apiLine: unknown,
  destinationValue: unknown,
  station: Station,
  network: NetworkConfig,
): string {
  const normalizedApiLine = normalizeLine(apiLine, network);
  if (normalizedApiLine) {
    return normalizedApiLine;
  }

  const destinationKey = String(destinationValue ?? "");
  const candidates = destinationLineOptions[destinationKey]
    ?? (destinationLines[destinationKey]
      ? [destinationLines[destinationKey]]
      : []);

  return station.lines.find((line) => candidates.includes(line))
    ?? candidates[0]
    ?? station.lines[0]
    ?? "";
}

function normalizeLine(value: unknown, network: NetworkConfig): string {
  const normalized = normalizeText(value);
  const aliases: Record<string, string> = {
    am: "Amarela",
    amarela: "Amarela",
    az: "Azul",
    azul: "Azul",
    vd: "Verde",
    vr: "Verde",
    verde: "Verde",
    vm: "Vermelha",
    vermelha: "Vermelha",
  };

  return aliases[normalized]
    ?? Object.keys(network.lineClass).find((line) => normalizeText(line) === normalized)
    ?? "";
}

function resolveDestinationStationCode(value: unknown, network: NetworkConfig): string {
  const destinationKey = String(value ?? "").trim();
  if (network.stations.some((station) => station.code === destinationKey)) {
    return destinationKey;
  }

  const label = destinationLabel(destinationKey, network);
  return network.stations.find(
    (station) => normalizeText(station.name) === normalizeText(label),
  )?.code ?? "";
}

function destinationLabel(value: unknown, network: NetworkConfig): string {
  const destinationKey = String(value ?? "");
  const officialName = destinationNames[destinationKey];
  const stationName = network.stations.find((station) => station.code === destinationKey)?.name;

  return officialName ?? stationName ?? destinationKey;
}

function estimatedProgress(train: LiveTrain, now: number): LiveTrainProgress | null {
  const secondsToAnchor = (train.anchorArrivalAt - now) / 1_000;

  if (secondsToAnchor > 0) {
    return progressBeforeAnchor(train, secondsToAnchor);
  }

  return progressAfterAnchor(train, Math.abs(secondsToAnchor));
}

function indexPosition({ fromIndex, toIndex, progress }: LiveTrainProgress): number {
  return fromIndex + (toIndex - fromIndex) * progress;
}

/** Devolve `null` quando não há correção ou já terminou: vale a estimativa. */
function correctedRoutePosition(train: LiveTrain, estimatedPosition: number, now: number): number | null {
  const { correction } = train;
  if (correction?.kind === "wait") {
    const hasCaughtUp = (estimatedPosition - correction.from) * train.directionSign >= 0;
    return hasCaughtUp ? null : correction.from;
  }

  if (correction?.kind === "glide") {
    // O relógio da animação pode estar ligeiramente atrás do instante da resposta.
    const elapsedRatio = clamp((now - correction.startedAt) / GLIDE_DURATION_MS, 0, 1);
    if (elapsedRatio === 1) {
      return null;
    }
    const glidingPosition = estimatedPosition - correction.gap * (1 - elapsedRatio) ** 3;
    return clamp(glidingPosition, 0, train.route.length - 1);
  }

  return null;
}

function progressAtPosition(train: LiveTrain, position: number): LiveTrainProgress {
  if (Number.isInteger(position)) {
    return stoppedProgress(train, position);
  }

  const fromIndex = train.directionSign === 1 ? Math.floor(position) : Math.ceil(position);
  const toIndex = fromIndex + train.directionSign;
  return { fromIndex, toIndex, progress: Math.abs(position - fromIndex), stopped: false };
}

function progressBeforeAnchor(train: LiveTrain, secondsToAnchor: number): LiveTrainProgress | null {
  let currentIndex = train.anchorStationIndex;
  let remainingSeconds = Math.max(0, secondsToAnchor);

  while (currentIndex >= 0 && currentIndex < train.route.length) {
    const previousIndex = currentIndex - train.directionSign;
    if (previousIndex < 0 || previousIndex >= train.route.length) {
      return stoppedProgress(train, currentIndex);
    }

    if (remainingSeconds <= BETWEEN_STATIONS_SECONDS) {
      const progress = 1 - clamp(remainingSeconds / BETWEEN_STATIONS_SECONDS, 0, 1);
      return { fromIndex: previousIndex, toIndex: currentIndex, progress, stopped: false };
    }

    remainingSeconds -= BETWEEN_STATIONS_SECONDS;
    if (remainingSeconds <= STATION_DWELL_SECONDS) {
      return stoppedProgress(train, previousIndex);
    }

    remainingSeconds -= STATION_DWELL_SECONDS;
    currentIndex = previousIndex;
  }

  return null;
}

function progressAfterAnchor(train: LiveTrain, secondsSinceAnchor: number): LiveTrainProgress | null {
  let currentIndex = train.anchorStationIndex;
  let elapsedSeconds = Math.max(0, secondsSinceAnchor);

  if (elapsedSeconds <= STATION_DWELL_SECONDS) {
    return stoppedProgress(train, currentIndex);
  }
  elapsedSeconds -= STATION_DWELL_SECONDS;

  while (currentIndex >= 0 && currentIndex < train.route.length) {
    const nextIndex = currentIndex + train.directionSign;
    if (nextIndex < 0 || nextIndex >= train.route.length) {
      return stoppedProgress(train, currentIndex);
    }

    if (elapsedSeconds <= BETWEEN_STATIONS_SECONDS) {
      const progress = clamp(elapsedSeconds / BETWEEN_STATIONS_SECONDS, 0, 1);
      return { fromIndex: currentIndex, toIndex: nextIndex, progress, stopped: false };
    }

    elapsedSeconds -= BETWEEN_STATIONS_SECONDS;
    currentIndex = nextIndex;
    if (elapsedSeconds <= STATION_DWELL_SECONDS) {
      return stoppedProgress(train, currentIndex);
    }
    elapsedSeconds -= STATION_DWELL_SECONDS;
  }

  return null;
}

function stoppedProgress(train: LiveTrain, stationIndex: number): LiveTrainProgress {
  return { fromIndex: stationIndex, toIndex: stationIndex + train.directionSign, progress: 0, stopped: true };
}

function stationPosition(
  train: LiveTrain,
  stationIndex: number,
  projection: Record<string, ProjectedPoint>,
): LiveTrainPosition | null {
  const point = projection[train.route[stationIndex]];
  if (!point) {
    return null;
  }

  const nextIndex = stationIndex + train.directionSign;
  const previousIndex = stationIndex - train.directionSign;
  const angleTarget = projection[train.route[nextIndex]]
    ?? projection[train.route[previousIndex]]
    ?? point;

  return {
    ...point,
    angle: angleBetween(point, angleTarget),
    nextStationCode: train.route[nextIndex] ?? train.route[stationIndex],
    stopped: true,
  };
}

function betweenStationsPosition(
  train: LiveTrain,
  { fromIndex, toIndex, progress }: LiveTrainProgress,
  projection: Record<string, ProjectedPoint>,
): LiveTrainPosition | null {
  const from = projection[train.route[fromIndex]];
  const to = projection[train.route[toIndex]];
  if (!from || !to) {
    return null;
  }

  return {
    x: from.x + (to.x - from.x) * progress,
    y: from.y + (to.y - from.y) * progress,
    angle: angleBetween(from, to),
    nextStationCode: train.route[toIndex],
    stopped: false,
  };
}

function angleBetween(from: ProjectedPoint, to: ProjectedPoint): number {
  const angle = Math.atan2(to.y - from.y, to.x - from.x) * 180 / Math.PI;
  return Number.isFinite(angle) ? angle : 0;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}
