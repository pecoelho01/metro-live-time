import {
  bestDestinationStation,
  findJourneyPath,
} from "@/app/(metro)/[network]/viagem/lib/journey-planner";
import {
  createStationSuggestion,
  isResolvedDestination,
  normalizeJourneyInput,
} from "@/app/(metro)/[network]/viagem/lib/journey-search";
import {
  lisbonTransportInterfaces,
  type TransportInterface,
} from "@/app/(metro)/[network]/viagem/lib/data";
import { distanceInMeters } from "@/app/lib/geo";
import { isRecord } from "@/app/lib/records";
import type {
  Coordinates,
  DestinationSuggestion,
  JourneyResult,
  RecommendedExit,
  ResolvedDestinationSuggestion,
} from "@/app/(metro)/[network]/viagem/lib/types";
import { normalizeText } from "@/app/lib/text";
import type { NetworkConfig, Station } from "@/app/lib/metro/types";

const MAX_METRO_WALKING_DISTANCE = 1_200;

export class JourneyPlanningError extends Error {
  constructor(
    public readonly code:
      | "destination_not_found"
      | "destination_not_selected"
      | "route_not_found",
  ) {
    super(code);
  }
}

export async function resolveDestination(
  input: string,
  selection: DestinationSuggestion | null,
  network: NetworkConfig,
): Promise<ResolvedDestinationSuggestion> {
  const query = input.trim();
  const normalizedQuery = normalizeJourneyInput(query);

  if (
    selection
    && normalizeJourneyInput(selection.label) === normalizedQuery
    && isResolvedDestination(selection)
  ) {
    return selection;
  }

  const station = network.stations.find(
    (candidate) => normalizeJourneyInput(candidate.name) === normalizedQuery,
  );
  const stationSuggestion = station && createStationSuggestion(station, network);

  if (stationSuggestion) {
    return stationSuggestion;
  }

  throw new JourneyPlanningError("destination_not_selected");
}

export async function createJourney(
  origin: Station,
  destination: ResolvedDestinationSuggestion,
  network: NetworkConfig,
): Promise<JourneyResult> {
  const recommendation = bestDestinationStation(origin, destination.coordinates, network);

  if (!recommendation) {
    throw new JourneyPlanningError("route_not_found");
  }

  if (recommendation.walkingDistance <= MAX_METRO_WALKING_DISTANCE) {
    return createMetroJourney(origin, destination, recommendation, network);
  }

  return createLongDistanceJourney(
    origin,
    destination,
    `${destination.label} ${destination.secondaryLabel}`,
    recommendation.walkingDistance,
    network,
  );
}

async function createMetroJourney(
  origin: Station,
  destination: ResolvedDestinationSuggestion,
  recommendation: NonNullable<ReturnType<typeof bestDestinationStation>>,
  network: NetworkConfig,
): Promise<JourneyResult> {
  const recommendedExit = await findRecommendedExit(
    recommendation.station,
    destination.coordinates,
    network,
  );
  const walkingDistance = recommendedExit
    ? distanceInMeters(
      [recommendedExit.latitude, recommendedExit.longitude],
      destination.coordinates,
    )
    : recommendation.walkingDistance;

  return {
    origin,
    destination: recommendation.station,
    place: destination,
    segments: recommendation.segments,
    walkingDistance,
    recommendedExit,
  };
}

async function createLongDistanceJourney(
  origin: Station,
  destination: ResolvedDestinationSuggestion,
  destinationQuery: string,
  walkingDistance: number,
  network: NetworkConfig,
): Promise<JourneyResult> {
  const transportInterface = findTransportInterface(destinationQuery, network);

  if (!transportInterface) {
    return {
      origin,
      destination: origin,
      place: destination,
      segments: [],
      walkingDistance,
      recommendedExit: null,
      fullTransitOnly: true,
    };
  }

  const interfaceStation = network.stations.find(
    (station) => station.code === transportInterface.stationCode,
  );
  if (!interfaceStation) {
    throw new JourneyPlanningError("route_not_found");
  }

  const segments = interfaceStation.code === origin.code
    ? []
    : findJourneyPath(origin, interfaceStation, network);
  if (!segments) {
    throw new JourneyPlanningError("route_not_found");
  }

  return {
    origin,
    destination: interfaceStation,
    place: destination,
    segments,
    walkingDistance: 0,
    recommendedExit: await findRecommendedExit(interfaceStation, transportInterface.coordinates, network),
    transportInterface,
  };
}

function findTransportInterface(
  destinationQuery: string,
  network: NetworkConfig,
): TransportInterface | null {
  if (network.id !== "lisbon") {
    return null;
  }

  const normalizedQuery = normalizeText(destinationQuery);
  const transportInterface = lisbonTransportInterfaces.find((candidate) => (
    matchesKeywords(normalizedQuery, candidate.keywords)
  ));
  if (!transportInterface) {
    return null;
  }

  const connectionRule = transportInterface.connectionRules?.find((rule) => (
    matchesKeywords(normalizedQuery, rule.keywords)
  ));
  return { ...transportInterface, connection: connectionRule?.connection ?? transportInterface.connection };
}

function matchesKeywords(normalizedQuery: string, keywords: string[]): boolean {
  return keywords.some((keyword) => normalizedQuery.includes(normalizeText(keyword)));
}

async function findRecommendedExit(
  station: Station,
  destination: Coordinates,
  network: NetworkConfig,
): Promise<RecommendedExit | null> {
  const coordinates = network.coordinates[station.code];
  if (!coordinates || network.id !== "lisbon") {
    return null;
  }

  try {
    const searchParams = new URLSearchParams({
      name: station.name,
      code: station.code,
      lat: String(coordinates[0]),
      lon: String(coordinates[1]),
    });
    const response = await fetch(`/api/station-exits?${searchParams}`);
    const payload: unknown = await response.json();
    const exits = Array.isArray(payload) ? payload.filter(isRecommendedExit) : [];

    if (!response.ok || exits.length === 0) {
      return null;
    }

    const sortedExits = [...exits].sort((left, right) => (
      distanceFromExit(left, destination) - distanceFromExit(right, destination)
    ));
    const selectedExit = sortedExits[0];

    return {
      ...selectedExit,
      label: `${selectedExit.elevator ? "Elevador — " : ""}${selectedExit.label || "Saída recomendada"}`,
    };
  } catch {
    return null;
  }
}

function isRecommendedExit(value: unknown): value is RecommendedExit {
  return isRecord(value)
    && typeof value.label === "string"
    && typeof value.latitude === "number"
    && typeof value.longitude === "number"
    && Number.isFinite(value.latitude)
    && Number.isFinite(value.longitude)
    && (value.elevator === undefined || typeof value.elevator === "boolean");
}

function distanceFromExit(exit: RecommendedExit, destination: Coordinates): number {
  return distanceInMeters([exit.latitude, exit.longitude], destination);
}
