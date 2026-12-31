import {
  createDepartureGroups,
  isMetroClosed,
  type Departure,
  type DepartureGroup,
} from "@/app/(metro)/[network]/lib/departures";
import { STATION_DWELL_SECONDS } from "@/app/(metro)/[network]/mapa/lib/live-map";
import type { NetworkConfig, Station } from "@/app/lib/metro/types";
import { isClosedWaitingPayload, waitingPayloadForStation } from "@/app/lib/metro/waiting";

/** A próxima partida e a seguinte. */
const DEPARTURES_PER_DIRECTION = 2;

export interface StationDirectionTimes {
  directionKey: string;
  destination: string;
  source: Departure["source"];
  departures: Departure[];
}

export interface StationLineTimes {
  line: string;
  directions: StationDirectionTimes[];
}

export type StationTimes = { isClosed: true } | { isClosed: false; lines: StationLineTimes[] };

interface Instants {
  /** Quando chegou a resposta; os seus tempos contam a partir daí. */
  fetchedAt: number;
  now: number;
}

/** Os mesmos tempos da página da estação, por linha e sentido, descontada a idade da resposta. */
export function stationTimes(
  payload: unknown,
  station: Station,
  network: NetworkConfig,
  { fetchedAt, now }: Instants,
): StationTimes {
  if (isClosedWaitingPayload(payload)) {
    return { isClosed: true };
  }

  const date = new Date(now);
  const stationPayload = waitingPayloadForStation(payload, station.code);
  const groups = createDepartureGroups(stationPayload, station, network, date);
  const estimatedGroups = createDepartureGroups([], station, network, date);
  const elapsedSeconds = Math.max(0, Math.floor((now - fetchedAt) / 1_000));
  const currentGroups = groups.flatMap((group) => currentGroup(group, elapsedSeconds, estimatedGroups));

  const hasLiveTimes = currentGroups.some((group) => group.source === "live");
  if (!hasLiveTimes && isMetroClosed(station, network, date)) {
    return { isClosed: true };
  }

  return { isClosed: false, lines: groupByLine(station, currentGroups) };
}

/** Um sentido em tempo real sem partidas por passar volta ao horário; as estimativas já são as de agora. */
function currentGroup(group: DepartureGroup, elapsedSeconds: number, estimatedGroups: DepartureGroup[]) {
  if (group.source === "estimated") {
    return [group];
  }

  const trains = withoutRepeatedVehicles(group.trains)
    .flatMap((departure) => agedDeparture(departure, elapsedSeconds));
  if (trains.length > 0) {
    return [{ ...group, trains }];
  }
  return estimatedGroups.filter((estimated) => estimated.directionKey === group.directionKey);
}

/** Nos terminais, a API prevê o mesmo comboio nos dois cais: a partida seguinte tem de ser de outro. */
function withoutRepeatedVehicles(departures: Departure[]): Departure[] {
  return departures.filter(({ vehicleId }, index) => (
    !vehicleId || departures.findIndex((departure) => departure.vehicleId === vehicleId) === index
  ));
}

/** Uma partida que passou fica "Agora" enquanto o comboio está na estação e depois sai. */
function agedDeparture(departure: Departure, elapsedSeconds: number): Departure[] {
  const waitSeconds = departure.seconds ?? (departure.minutes ?? 0) * 60;
  const remainingSeconds = waitSeconds - elapsedSeconds;
  if (remainingSeconds < -STATION_DWELL_SECONDS) {
    return [];
  }

  const secondsLeft = Math.max(0, remainingSeconds);
  return departure.seconds == null
    ? [{ ...departure, minutes: Math.ceil(secondsLeft / 60) }]
    : [{ ...departure, seconds: secondsLeft }];
}

/** Os sentidos ficam sempre pela mesma ordem, para não saltarem entre atualizações. */
function groupByLine(station: Station, groups: DepartureGroup[]): StationLineTimes[] {
  return station.lines.map((line) => ({
    line,
    directions: groups
      .filter((group) => group.line === line)
      .sort((left, right) => left.directionKey.localeCompare(right.directionKey))
      .map(({ directionKey, destination, source, trains }) => (
        { directionKey, destination, source, departures: trains.slice(0, DEPARTURES_PER_DIRECTION) }
      )),
  }));
}
