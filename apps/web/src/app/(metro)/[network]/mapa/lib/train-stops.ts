import {
  BETWEEN_STATIONS_SECONDS,
  liveTrainProgress,
  STATION_DWELL_SECONDS,
  type LiveTrain,
  type LiveTrainProgress,
} from "@/app/(metro)/[network]/mapa/lib/live-map";

/** Paragens mostradas depois da próxima. */
export const FOLLOWING_STOPS_COUNT = 3;
const SECONDS_PER_STOP = STATION_DWELL_SECONDS + BETWEEN_STATIONS_SECONDS;

export type TrainState = "moving" | "at-station" | "at-origin" | "finished";

export interface TrainStop {
  stationCode: string;
  seconds: number;
  isEstimated: boolean;
}

export interface TrainStops {
  state: TrainState;
  /** Estação onde o comboio está parado; `null` em movimento. */
  currentStationCode: string | null;
  /** A próxima paragem e as seguintes; vazio no fim da viagem. */
  stops: TrainStop[];
  /** Só no terminal de partida e com previsão real por cumprir. */
  departureSeconds: number | null;
}

/** Parte de `liveTrainProgress`, para o cartão concordar com a posição do marcador. */
export function trainStops(train: LiveTrain, now: number): TrainStops | null {
  const progress = liveTrainProgress(train, now);
  if (!progress) {
    return null;
  }

  const state = trainState(train, progress);
  return {
    state,
    currentStationCode: progress.stopped ? train.route[progress.fromIndex] : null,
    stops: state === "finished" ? [] : upcomingStops(train, progress.toIndex, now),
    departureSeconds: state === "at-origin" ? originDeparture(train, progress.fromIndex, now) : null,
  };
}

function trainState(train: LiveTrain, { stopped, fromIndex, toIndex }: LiveTrainProgress): TrainState {
  if (!stopped) {
    return "moving";
  }
  if (train.route[toIndex] === undefined) {
    return "finished";
  }
  return train.route[fromIndex - train.directionSign] === undefined ? "at-origin" : "at-station";
}

function upcomingStops(train: LiveTrain, nextIndex: number, now: number): TrainStop[] {
  const stops: TrainStop[] = [];
  let previousSeconds = 0;

  for (let step = 0; step <= FOLLOWING_STOPS_COUNT; step += 1) {
    const stationIndex = nextIndex + step * train.directionSign;
    const stationCode = train.route[stationIndex];
    if (stationCode === undefined) {
      break;
    }

    const prediction = train.predictions.find((candidate) => candidate.stationIndex === stationIndex);
    const arrivalAt = prediction?.arrivalAt ?? estimatedArrival(train, stationIndex);
    previousSeconds = Math.max(previousSeconds, secondsUntil(arrivalAt, now));
    stops.push({ stationCode, seconds: previousSeconds, isEstimated: !prediction });
  }

  return stops;
}

/**
 * Durações fixas a partir da previsão real anterior, sem passar da seguinte; antes da primeira previsão,
 * para trás a partir dela.
 */
function estimatedArrival(train: LiveTrain, stationIndex: number): number {
  const predictions = train.predictions
    .map(({ stationIndex: predictedIndex, arrivalAt }) => (
      { stopsAway: (stationIndex - predictedIndex) * train.directionSign, arrivalAt }
    ))
    .sort((left, right) => left.stopsAway - right.stopsAway);
  const previous = predictions.find((prediction) => prediction.stopsAway > 0);
  const following = predictions.filter((prediction) => prediction.stopsAway < 0).at(-1);
  const reference = previous ?? following ?? { stopsAway: 0, arrivalAt: train.anchorArrivalAt };
  const arrivalAt = reference.arrivalAt + reference.stopsAway * SECONDS_PER_STOP * 1_000;

  return Math.min(arrivalAt, following?.arrivalAt ?? arrivalAt);
}

function originDeparture(train: LiveTrain, originIndex: number, now: number): number | null {
  const prediction = train.predictions.find((candidate) => candidate.stationIndex === originIndex);
  const seconds = prediction ? secondsUntil(prediction.arrivalAt, now) : 0;

  return seconds > 0 ? seconds : null;
}

function secondsUntil(instant: number, now: number): number {
  return Math.max(0, Math.round((instant - now) / 1_000));
}
