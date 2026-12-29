"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { NetworkConfig, Station } from "@/app/lib/metro/types";
import {
  createFavoriteGroupsDocument,
  DEFAULT_FAVORITE_GROUP_ID,
  DEFAULT_FAVORITE_GROUP_NAME,
  migrateFavoriteGroups,
  parseFavoriteGroups,
  type FavoriteGroup,
} from "@/app/(metro)/[network]/home/lib/favorite-groups";

type FavoriteGroupsChange = (groups: FavoriteGroup[]) => FavoriteGroup[];

export function useFavoriteGroups(network: NetworkConfig) {
  const storageKey = `metro-favorite-groups-${network.id}`;
  const legacyStorageKey = `metro-favorite-stations-${network.id}`;
  const [groups, setGroups] = useState<FavoriteGroup[]>([{
    id: DEFAULT_FAVORITE_GROUP_ID,
    name: DEFAULT_FAVORITE_GROUP_NAME,
    stationCodes: [],
    stationDirections: {},
  }]);
  const [storageError, setStorageError] = useState(false);
  // Alterações que o armazenamento recusou: ficam no ecrã e voltam a ser aplicadas na gravação seguinte.
  const unsavedChanges = useRef<FavoriteGroupsChange[]>([]);

  useEffect(() => {
    unsavedChanges.current = [];
    const favoritesDocument = migrateFavoriteGroups(
      readJson(storageKey),
      readJson(legacyStorageKey),
      network,
    );
    // A sincronização é necessária porque a rede é selecionada pelo segmento da URL.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setGroups(favoritesDocument.groups);
    setStorageError(!writeJson(storageKey, favoritesDocument));
  }, [legacyStorageKey, network, storageKey]);

  useEffect(() => {
    /** Só lê: gravar aqui faria os separadores responderem um ao outro. Uma chave `null` significa que foi tudo apagado. */
    function showGroupsFromOtherTab(event: StorageEvent) {
      if (event.key !== null && event.key !== storageKey) return;

      const storedGroups = readStoredGroups(storageKey, legacyStorageKey, network);
      if (storedGroups) setGroups(applyChanges(storedGroups, unsavedChanges.current));
    }

    window.addEventListener("storage", showGroupsFromOtherTab);
    return () => window.removeEventListener("storage", showGroupsFromOtherTab);
  }, [legacyStorageKey, network, storageKey]);

  const favoriteCodes = useMemo(
    () => [...new Set(groups.flatMap((group) => group.stationCodes))],
    [groups],
  );
  const favoriteStations = useMemo(
    () => favoriteCodes.flatMap((code) => {
      const station = network.stations.find((candidate) => candidate.code === code);
      return station ? [station] : [];
    }),
    [favoriteCodes, network.stations],
  );

  /** Parte do que está guardado agora, porque outro separador pode ter gravado sem o evento `storage` ter chegado. */
  function updateGroups(change: FavoriteGroupsChange) {
    const storedGroups = readStoredGroups(storageKey, legacyStorageKey, network);
    const changes = [...unsavedChanges.current, change];
    // Sem uma leitura válida, parte do ecrã, que já inclui as alterações por guardar.
    const nextGroups = storedGroups ? applyChanges(storedGroups, changes) : change(groups);
    const isSaved = writeJson(storageKey, createFavoriteGroupsDocument(nextGroups));
    unsavedChanges.current = isSaved ? [] : changes;
    setGroups(nextGroups);
    setStorageError(!isSaved);
  }

  function addGroup(name: string, station?: Station): string | null {
    return station ? addGroupAndSave(name, station) : addGroupWithStations(name, []);
  }

  function addGroupAndSave(name: string, station: Station, direction = ""): string | null {
    return addGroupWithStations(name, [station.code], { [station.code]: direction });
  }

  function addGroupWithStations(
    name: string,
    stationCodes: string[],
    stationDirections: Record<string, string> = {},
  ): string | null {
    const trimmedName = name.trim();
    if (!trimmedName) return null;
    const id = createId();
    updateGroups((currentGroups) => [...currentGroups, { id, name: trimmedName, stationCodes, stationDirections }]);
    return id;
  }

  function renameGroup(groupId: string, name: string) {
    const trimmedName = name.trim();
    if (!trimmedName || groupId === DEFAULT_FAVORITE_GROUP_ID) return;
    updateGroups((currentGroups) => currentGroups.map((group) => (
      group.id === groupId ? { ...group, name: trimmedName } : group
    )));
  }

  function removeGroup(groupId: string) {
    if (groupId === DEFAULT_FAVORITE_GROUP_ID) return;
    updateGroups((currentGroups) => currentGroups.filter((group) => group.id !== groupId));
  }

  /** O ecrã decide se é para guardar ou remover, para repetir uma remoção feita noutro separador não a desfazer. */
  function toggleStation(groupId: string, station: Station, direction = "") {
    const isInGroup = groups.some((group) => group.id === groupId && group.stationCodes.includes(station.code));
    if (!isInGroup) {
      saveStation(station, groupId, direction);
      return;
    }
    updateGroups((currentGroups) => currentGroups.map((group) => (
      group.id === groupId ? removeStationFromGroup(group, station.code) : group
    )));
  }

  function saveStation(station: Station, groupId: string, direction = "") {
    updateGroups((currentGroups) => saveStationInGroups(currentGroups, groupId, station.code, direction));
  }

  function isFavorite(station: Station) {
    return favoriteCodes.includes(station.code);
  }

  function toggleFavorite(station: Station) {
    if (isFavorite(station)) {
      updateGroups((currentGroups) => currentGroups.map((group) => removeStationFromGroup(group, station.code)));
      return;
    }
    saveStation(station, DEFAULT_FAVORITE_GROUP_ID);
  }

  return {
    groups,
    storageError,
    favoriteCodes,
    favoriteStations,
    isFavorite,
    addGroup,
    addGroupAndSave,
    renameGroup,
    removeGroup,
    toggleStation,
    saveStation,
    toggleFavorite,
  };
}

function applyChanges(groups: FavoriteGroup[], changes: FavoriteGroupsChange[]): FavoriteGroup[] {
  return changes.reduce((currentGroups, change) => change(currentGroups), groups);
}

/** Se o grupo foi eliminado noutro separador, continua eliminado e a estação fica no grupo por defeito. */
function saveStationInGroups(
  groups: FavoriteGroup[],
  groupId: string,
  stationCode: string,
  direction: string,
): FavoriteGroup[] {
  const targetGroupId = groups.some((group) => group.id === groupId) ? groupId : DEFAULT_FAVORITE_GROUP_ID;
  return groups.map((group) => (
    group.id === targetGroupId ? saveStationInGroup(group, stationCode, direction) : group
  ));
}

/** Acrescenta a estação se ainda não existir. Uma direção vazia mantém a que já estava guardada. */
function saveStationInGroup(group: FavoriteGroup, stationCode: string, direction: string): FavoriteGroup {
  const stationCodes = group.stationCodes.includes(stationCode)
    ? group.stationCodes
    : [...group.stationCodes, stationCode];
  const savedDirection = direction || group.stationDirections?.[stationCode] || "";
  return {
    ...group,
    stationCodes,
    stationDirections: { ...(group.stationDirections || {}), [stationCode]: savedDirection },
  };
}

function removeStationFromGroup(group: FavoriteGroup, stationCode: string): FavoriteGroup {
  const stationDirections = { ...(group.stationDirections || {}) };
  delete stationDirections[stationCode];
  return {
    ...group,
    stationCodes: group.stationCodes.filter((code) => code !== stationCode),
    stationDirections,
  };
}

/** Devolve `null` quando o armazenamento está bloqueado ou o que lá está não é um documento válido. */
function readStoredGroups(
  storageKey: string,
  legacyStorageKey: string,
  network: NetworkConfig,
): FavoriteGroup[] | null {
  try {
    const storedText = localStorage.getItem(storageKey);
    if (storedText === null) return migrateFavoriteGroups(null, readJson(legacyStorageKey), network).groups;
    return parseFavoriteGroups(JSON.parse(storedText), network)?.groups ?? null;
  } catch {
    return null;
  }
}

function readJson(key: string): unknown {
  try {
    const storedText = localStorage.getItem(key);
    return storedText ? JSON.parse(storedText) : null;
  } catch {
    // Armazenamento bloqueado ou JSON corrompido: começa sem favoritos guardados.
    return null;
  }
}

function writeJson(key: string, storedValue: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(storedValue));
    return true;
  } catch {
    return false;
  }
}

function createId(): string {
  return `favorite-group-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}
