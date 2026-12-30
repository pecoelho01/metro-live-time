import {
  parseFavoriteGroupColor,
  parseFavoriteGroupIcon,
  type FavoriteGroupColorId,
  type FavoriteGroupIconId,
} from "@/app/(metro)/[network]/home/lib/favorite-group-appearance";
import type { NetworkConfig } from "@/app/lib/metro/types";
import { isRecord } from "@/app/lib/records";

export const DEFAULT_FAVORITE_GROUP_NAME = "Os meus favoritos";
export const DEFAULT_FAVORITE_GROUP_ID = "my-favorites";
const OVERLAPPING_FAVORITE_GROUP_ID = "favoritos-autonomos-sobrepostos";
const OVERLAPPING_FAVORITE_GROUP_NAME = "Favoritos autónomos sobrepostos";

export interface FavoriteGroup {
  id: string;
  name: string;
  stationCodes: string[];
  stationDirections?: Record<string, string>;
  /** Sem ícone guardado, o grupo mostra a estrela. */
  icon?: FavoriteGroupIconId;
  color?: FavoriteGroupColorId;
}

export interface FavoriteGroupsDocument {
  version: 1;
  groups: FavoriteGroup[];
  ungroupedStationCodes: string[];
  ungroupedStationDirections: Record<string, string>;
}

export function createFavoriteGroupsDocument(
  groups: FavoriteGroup[],
  ungroupedStationCodes: string[] = [],
  ungroupedStationDirections: Record<string, string> = {},
): FavoriteGroupsDocument {
  return { version: 1, groups, ungroupedStationCodes, ungroupedStationDirections };
}

function withDefaultFavoriteGroup(
  groups: FavoriteGroup[],
  ungroupedStationCodes: string[],
  ungroupedStationDirections: Record<string, string>,
): FavoriteGroupsDocument {
  const defaultGroupIndex = groups.findIndex((group) => group.id === DEFAULT_FAVORITE_GROUP_ID);
  const defaultGroup = groups[defaultGroupIndex];
  const defaultStationCodes = [...new Set(defaultGroup?.stationCodes || [])];
  const defaultStationDirections = { ...(defaultGroup?.stationDirections || {}) };
  const defaultCodes = new Set(defaultStationCodes);
  const overlappingStationCodes = ungroupedStationCodes.filter((code) => defaultCodes.has(code));
  const standaloneStationCodes = ungroupedStationCodes.filter((code) => !defaultCodes.has(code));
  const standaloneStationDirections = Object.fromEntries(
    Object.entries(ungroupedStationDirections).filter(([code]) => standaloneStationCodes.includes(code)),
  );
  const overlappingGroup = overlappingStationCodes.length > 0
    ? {
      id: OVERLAPPING_FAVORITE_GROUP_ID,
      name: OVERLAPPING_FAVORITE_GROUP_NAME,
      stationCodes: overlappingStationCodes,
      stationDirections: Object.fromEntries(
        overlappingStationCodes
          .filter((code) => typeof ungroupedStationDirections[code] === "string")
          .map((code) => [code, ungroupedStationDirections[code]]),
      ),
    }
    : null;
  const nextGroups = groups.filter((group) => group.id !== DEFAULT_FAVORITE_GROUP_ID);
  // Fica na posição guardada; se ainda não existir, é criado em primeiro.
  nextGroups.splice(Math.max(defaultGroupIndex, 0), 0, {
    ...defaultGroup,
    id: DEFAULT_FAVORITE_GROUP_ID,
    name: DEFAULT_FAVORITE_GROUP_NAME,
    stationCodes: [...defaultStationCodes, ...standaloneStationCodes],
    stationDirections: { ...defaultStationDirections, ...standaloneStationDirections },
  });
  if (overlappingGroup) nextGroups.push(overlappingGroup);
  return createFavoriteGroupsDocument(nextGroups);
}

export function parseFavoriteGroups(
  value: unknown,
  network: NetworkConfig,
): FavoriteGroupsDocument | null {
  if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.groups)) {
    return null;
  }

  const validCodes = getNetworkStationCodes(network);
  const ungroupedStationCodes = parseStationCodes(value.ungroupedStationCodes, validCodes);
  const ungroupedStationDirections = parseStationDirections(
    value.ungroupedStationDirections,
    new Set(ungroupedStationCodes),
  );
  const groups = value.groups.flatMap((group) => parseFavoriteGroup(group, validCodes));

  return withDefaultFavoriteGroup(groups, ungroupedStationCodes, ungroupedStationDirections);
}

function parseFavoriteGroup(group: unknown, validCodes: Set<string>): FavoriteGroup[] {
  if (!isRecord(group) || typeof group.id !== "string" || typeof group.name !== "string") {
    return [];
  }

  const stationCodes = parseStationCodes(group.stationCodes, validCodes);
  const stationDirections = parseStationDirections(group.stationDirections, new Set(stationCodes));
  const icon = parseFavoriteGroupIcon(group.icon);
  const color = parseFavoriteGroupColor(group.color);
  return [{
    id: group.id,
    name: group.name.trim() || DEFAULT_FAVORITE_GROUP_NAME,
    stationCodes,
    stationDirections,
    ...(icon ? { icon } : {}),
    ...(color ? { color } : {}),
  }];
}

export function migrateFavoriteGroups(
  groupedValue: unknown,
  flatValue: unknown,
  network: NetworkConfig,
): FavoriteGroupsDocument {
  const parsedGroups = parseFavoriteGroups(groupedValue, network);
  if (parsedGroups) return parsedGroups;

  const stationCodes = parseStationCodes(flatValue, getNetworkStationCodes(network));
  return createFavoriteGroupsDocument([{
    id: DEFAULT_FAVORITE_GROUP_ID,
    name: DEFAULT_FAVORITE_GROUP_NAME,
    stationCodes,
  }]);
}

function getNetworkStationCodes(network: NetworkConfig) {
  return new Set(network.stations.map((station) => station.code));
}

/** Mantém apenas códigos de estação conhecidos, sem repetições e pela ordem original. */
function parseStationCodes(value: unknown, validCodes: Set<string>): string[] {
  if (!Array.isArray(value)) return [];

  const stationCodes = value.filter(
    (code): code is string => typeof code === "string" && validCodes.has(code),
  );
  return [...new Set(stationCodes)];
}

function parseStationDirections(value: unknown, allowedCodes: Set<string>): Record<string, string> {
  if (!isRecord(value)) return {};

  const stationDirections: Record<string, string> = {};
  for (const [code, direction] of Object.entries(value)) {
    if (allowedCodes.has(code) && typeof direction === "string") {
      stationDirections[code] = direction;
    }
  }
  return stationDirections;
}
