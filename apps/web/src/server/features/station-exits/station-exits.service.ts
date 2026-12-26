import {
  fetchCatalogStationPage,
  fetchSubwayEntrances,
} from "@/server/features/station-exits/station-exits.gateway";
import {
  mapOpenStreetMapExits,
  parseCatalogStationExits,
} from "@/server/features/station-exits/station-exits.mapper";
import type { StationExit } from "@/server/features/station-exits/station-exits.types";
import { createHttpError } from "@/server/http";

const STATION_EXIT_CACHE_MS = 7 * 24 * 60 * 60 * 1_000;
const MAX_CACHE_ENTRIES = 200;

interface CacheEntry<T> {
  createdAt: number;
  value: T;
}

const stationExitCache = new Map<string, CacheEntry<StationExit[]>>();

function cachedValue<T>(cache: Map<string, CacheEntry<T>>, key: string, lifetime: number): T | undefined {
  const entry = cache.get(key);
  return entry && Date.now() - entry.createdAt < lifetime ? entry.value : undefined;
}

function storeValue<T>(cache: Map<string, CacheEntry<T>>, key: string, value: T) {
  if (cache.size >= MAX_CACHE_ENTRIES) {
    // Os Maps mantêm a ordem de inserção, por isso a primeira chave é a mais antiga.
    const oldestKey = cache.keys().next().value;
    if (oldestKey !== undefined) cache.delete(oldestKey);
  }
  cache.set(key, { createdAt: Date.now(), value });
}

export async function getStationExits(
  name: string | null,
  code: string | null,
  latitude: string | null,
  longitude: string | null,
) {
  const stationName = String(name || "").trim().slice(0, 80);
  const stationCode = String(code || "").trim().toLowerCase();
  const lat = Number(latitude);
  const lon = Number(longitude);
  if (!stationName || !/^[a-z]{2}$/.test(stationCode) || !Number.isFinite(lat) || !Number.isFinite(lon)) {
    throw createHttpError("Estação ou coordenadas inválidas.", 400);
  }

  const cacheKey = `${stationCode}:${lat.toFixed(4)}:${lon.toFixed(4)}`;
  const cached = cachedValue(stationExitCache, cacheKey, STATION_EXIT_CACHE_MS);
  if (cached) return cached;

  const catalogExits = await getCatalogStationExits(stationCode);
  const exits = catalogExits.length > 0
    ? catalogExits
    : await getOpenStreetMapExits(stationName, lat, lon);
  // Uma lista vazia pode vir de uma falha temporária do catálogo; guardá-la esconderia as saídas durante dias.
  if (exits.length > 0) storeValue(stationExitCache, cacheKey, exits);
  return exits;
}

async function getCatalogStationExits(stationCode: string): Promise<StationExit[]> {
  try {
    const page = await fetchCatalogStationPage(stationCode);
    if (!page.ok) return [];
    return parseCatalogStationExits(page.text, stationCode);
  } catch {
    // O catálogo é uma fonte opcional: se falhar, as saídas vêm do OpenStreetMap.
    return [];
  }
}

async function getOpenStreetMapExits(
  stationName: string,
  latitude: number,
  longitude: number,
): Promise<StationExit[]> {
  const response = await fetchSubwayEntrances(latitude, longitude);
  return mapOpenStreetMapExits(response, stationName);
}
