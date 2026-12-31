import { DEFAULT_HEADWAY_MINUTES, estimateWaitSeconds, hasServiceStarted } from "@/app/(metro)/[network]/lib/departures";
import { journeyAccessGuides } from "@/app/(metro)/[network]/viagem/lib/data";
import {
  journeyDirection,
  type JourneySegment,
} from "@/app/(metro)/[network]/viagem/lib/journey-planner";
import type {
  JourneyResult,
  RecommendedExit,
  ResolvedDestinationSuggestion,
} from "@/app/(metro)/[network]/viagem/lib/types";
import { normalizeText } from "@/app/lib/text";
import type { NetworkConfig, Station } from "@/app/lib/metro/types";

const BETWEEN_STATIONS_SECONDS = 105;
const TRANSFER_SECONDS = 4 * 60;

export interface RenderedSegment {
  segment: JourneySegment;
  departure: Date;
  arrival: Date;
  start: Station;
  end: Station;
  direction: Station | null;
  /** Esperas em tempo real, em segundos, contadas a partir da chegada ao cais do troço. */
  liveWaits: number[];
  /** Tempos reais, se existirem, ou estimados a partir da chegada do passageiro à estação do troço. */
  waits: number[];
  /** Quando é falso, `departure` e `arrival` não têm significado e não podem ser apresentadas. */
  hasTrain: boolean;
}

export function buildRenderedSegments(
  segments: JourneySegment[],
  liveWaitsBySegment: Record<number, number[]>,
  network: NetworkConfig,
  journeyStart: Date,
): RenderedSegment[] {
  let currentTime = journeyStart;

  return segments.flatMap((segment, index) => {
    if (index > 0) {
      currentTime = addSeconds(currentTime, TRANSFER_SECONDS);
    }

    const start = network.stations.find((station) => station.code === segment.codes[0]);
    const end = network.stations.find((station) => station.code === segment.codes.at(-1));
    if (!start || !end) {
      return [];
    }

    const direction = journeyDirection(segment, network);
    const secondsUntilPlatform = (currentTime.getTime() - journeyStart.getTime()) / 1_000;
    const liveWaits = waitsFromPlatformArrival(liveWaitsBySegment[index] ?? [], secondsUntilPlatform);
    const waits = liveWaits.length
      ? liveWaits
      : estimateWaitSeconds({
        line: segment.line,
        station: start,
        destinationCode: direction?.code ?? "",
        network,
        now: currentTime,
        segmentEndCode: end.code,
      });
    const hasTrain = liveWaits.length > 0 || isTrainExpected(waits, segment, network, currentTime);
    const waitSeconds = waits[0] ?? 0;
    const departure = addSeconds(currentTime, waitSeconds);
    const travelSeconds = ((segment.codes.length - 1) * BETWEEN_STATIONS_SECONDS);
    const arrival = addSeconds(departure, travelSeconds);

    currentTime = arrival;

    return [{
      segment,
      departure,
      arrival,
      start,
      end,
      direction,
      liveWaits,
      waits,
      hasTrain,
    }];
  });
}

export function getAccessGuide(
  network: NetworkConfig,
  station: Station,
  type: "entrance" | "exit",
  destinationQuery = "",
  recommendedExit: RecommendedExit | null = null,
): string {
  if (type === "exit" && recommendedExit?.label) {
    return recommendedExit.label;
  }

  const guide = journeyAccessGuides[network.id][station.code];
  if (!guide) {
    return type === "entrance"
      ? `Usa o acesso principal da estação ${station.name}.`
      : `Segue a sinalização para a saída principal de ${station.name}.`;
  }

  if (type === "exit" && guide.alternatives) {
    const normalizedQuery = normalizeText(destinationQuery);
    const alternative = guide.alternatives.find((item) => (
      item.keywords.some((keyword) => (normalizedQuery.includes(normalizeText(keyword))))
    ));

    if (alternative) {
      return alternative.label;
    }
  }

  return guide[type] || station.name;
}

export function walkingMapsUrl(result: JourneyResult): string {
  const origin = result.recommendedExit
    ? `${result.recommendedExit.latitude},${result.recommendedExit.longitude}`
    : `${result.destination.name} metro`;
  const destination = result.place.coordinates.join(",");

  return googleMapsDirectionsUrl(origin, destination, "walking");
}

export function transitMapsUrl(
  origin: Station,
  place: ResolvedDestinationSuggestion,
  network: NetworkConfig,
): string {
  const originCoordinates = network.coordinates[origin.code];
  const originValue = originCoordinates?.join(",") || origin.name;
  const destination = place.coordinates.join(",");

  return googleMapsDirectionsUrl(originValue, destination, "transit");
}

export function calculateDurationMinutes(start: Date, end: Date, walkingDistance: number): number {
  const metroMinutes = Math.ceil((end.getTime() - start.getTime()) / 60_000);
  const walkingMinutes = Math.ceil(walkingDistance / 80);

  return Math.max(1, metroMinutes + walkingMinutes);
}

export function formatTime(date: Date): string {
  return date.toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Lisbon" });
}

export function formatDistance(distance: number): string {
  if (distance < 1_000) {
    return `${Math.round(distance / 10) * 10} m`;
  }

  return `${(distance / 1_000).toFixed(1)} km`;
}

export function formatWait(seconds: number): string {
  return seconds < 60
    ? `${seconds} s`
    : `${Math.floor(seconds / 60)} m`;
}

/** Exclui os comboios que partem antes da chegada ao cais; um que parta nesse instante ainda serve. */
function waitsFromPlatformArrival(waitsFromNow: number[], secondsUntilPlatform: number): number[] {
  return waitsFromNow
    .filter((waitSeconds) => waitSeconds >= secondsUntilPlatform)
    .map((waitSeconds) => waitSeconds - secondsUntilPlatform);
}

function isTrainExpected(waits: number[], segment: JourneySegment, network: NetworkConfig, now: Date): boolean {
  if (waits.length === 0) return false;
  // Depois da abertura, o primeiro comboio pode demorar a chegar às estações longe do terminal.
  if (hasServiceStarted(now)) return true;

  const headwayMinutes = network.lineHeadwayMinutes[segment.line] || DEFAULT_HEADWAY_MINUTES;
  return waits[0] <= headwayMinutes * 60;
}

function googleMapsDirectionsUrl(
  origin: string,
  destination: string,
  travelMode: "walking" | "transit",
): string {
  const searchParams = new URLSearchParams({
    api: "1",
    origin,
    destination,
    travelmode: travelMode,
  });

  return `https://www.google.com/maps/dir/?${searchParams}`;
}

function addSeconds(date: Date, seconds: number): Date {
  return new Date(date.getTime() + seconds * 1_000);
}
