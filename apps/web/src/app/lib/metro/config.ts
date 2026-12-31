import {
  lisbonLineClass,
  lisbonLineHeadwayMinutes,
  lisbonLineRoutes,
  lisbonLineTerminals,
  lisbonStationCoordinates,
  lisbonStations,
} from "@/app/lib/metro/lisbon/data";
import { lisbonTimetable } from "@/app/lib/metro/lisbon/timetable-data";
import { portoMetroData } from "@/app/lib/metro/porto/data";
import type { NetworkConfig, NetworkId, NetworkSlug } from "@/app/lib/metro/types";

const networks: Record<NetworkId, NetworkConfig> = {
  lisbon: {
    id: "lisbon",
    slug: "lisboa",
    label: "Metro de Lisboa",
    shortLabel: "Lisboa",
    dataMode: "live",
    sunlightCoordinates: [38.7223, -9.1393],
    destinationSearchBounds: {
      low: { latitude: 38.35, longitude: -9.60 },
      high: { latitude: 39.05, longitude: -8.65 },
    },
    stations: lisbonStations,
    lineClass: lisbonLineClass,
    coordinates: lisbonStationCoordinates,
    lineRoutes: lisbonLineRoutes,
    lineTerminals: lisbonLineTerminals,
    lineHeadwayMinutes: lisbonLineHeadwayMinutes,
    statusLines: ["Azul", "Amarela", "Verde", "Vermelha"],
    timetable: lisbonTimetable,
  },
  porto: {
    id: "porto",
    slug: "porto",
    label: "Metro do Porto",
    shortLabel: "Porto",
    dataMode: "estimated",
    sunlightCoordinates: [41.1579, -8.6291],
    destinationSearchBounds: {
      low: { latitude: 40.75, longitude: -8.85 },
      high: { latitude: 41.55, longitude: -8.00 },
    },
    stations: portoMetroData.stations,
    lineClass: portoMetroData.lineClass,
    coordinates: portoMetroData.coordinates,
    lineRoutes: portoMetroData.lineRoutes,
    lineTerminals: portoMetroData.lineTerminals,
    lineHeadwayMinutes: portoMetroData.lineHeadwayMinutes,
    statusLines: ["A", "B", "Bx", "C", "D", "E", "F"],
    timetable: null,
  },
};

const networkIdsBySlug: Record<NetworkSlug, NetworkId> = { lisboa: "lisbon", porto: "porto" };

export function getNetworkById(networkId: NetworkId): NetworkConfig {
  return networks[networkId];
}

export function getNetworks(): NetworkConfig[] {
  return Object.values(networks);
}

export function getNetworkBySlug(slug: string): NetworkConfig | null {
  return isNetworkSlug(slug) ? networks[networkIdsBySlug[slug]] : null;
}

// `Object.hasOwn` evita aceitar chaves herdadas, como "toString", vindas do URL.
function isNetworkSlug(slug: string): slug is NetworkSlug {
  return Object.hasOwn(networkIdsBySlug, slug);
}
