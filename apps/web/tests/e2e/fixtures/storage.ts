import type { Page } from "@playwright/test";

const SEEDED_FLAG_KEY = "e2e-storage-seeded";

type NetworkId = "lisbon" | "porto";

interface SeededFavoriteGroup {
  id: string;
  name: string;
  stationCodes: string[];
  stationDirections?: Record<string, string>;
}

/**
 * Escreve valores no localStorage antes de a página carregar, apenas na primeira navegação do teste.
 * Assim um reload mostra o que a aplicação guardou e não volta ao estado inicial.
 */
export async function seedLocalStorage(page: Page, entries: Record<string, string>) {
  await page.addInitScript(({ seededFlagKey, storageEntries }) => {
    if (sessionStorage.getItem(seededFlagKey)) return;

    Object.entries(storageEntries).forEach(([key, storedText]) => localStorage.setItem(key, storedText));
    sessionStorage.setItem(seededFlagKey, "true");
  }, { seededFlagKey: SEEDED_FLAG_KEY, storageEntries: entries });
}

export function favoriteGroupsStorageKey(networkId: NetworkId) {
  return `metro-favorite-groups-${networkId}`;
}

export function networkFavoriteGroups(networkId: NetworkId, groups: SeededFavoriteGroup[]) {
  const favoriteGroupsDocument = { version: 1, groups, ungroupedStationCodes: [], ungroupedStationDirections: {} };
  return { [favoriteGroupsStorageKey(networkId)]: JSON.stringify(favoriteGroupsDocument) };
}

export function lisbonFavoriteGroups(groups: SeededFavoriteGroup[]) {
  return networkFavoriteGroups("lisbon", groups);
}

/** Lê os grupos de favoritos que a aplicação guardou, para confirmar o que fica no browser. */
export async function readFavoriteGroups(page: Page, networkId: NetworkId = "lisbon"): Promise<SeededFavoriteGroup[]> {
  const storedText = await page.evaluate((key) => localStorage.getItem(key), favoriteGroupsStorageKey(networkId));
  if (!storedText) return [];

  const favoriteGroupsDocument: unknown = JSON.parse(storedText);
  if (typeof favoriteGroupsDocument !== "object" || favoriteGroupsDocument === null) return [];
  if (!("groups" in favoriteGroupsDocument) || !Array.isArray(favoriteGroupsDocument.groups)) return [];
  return favoriteGroupsDocument.groups;
}

/**
 * Faz o localStorage recusar a escrita dos favoritos, como num browser sem espaço ou com o armazenamento bloqueado.
 * Só as chaves dos favoritos falham, para o tema e o resto da aplicação continuarem a funcionar.
 */
export async function blockFavoriteWrites(page: Page) {
  await page.addInitScript(() => {
    const writeToStorage = Storage.prototype.setItem;
    Storage.prototype.setItem = function setItemUnlessFavorites(key: string, storedText: string) {
      if (this === window.localStorage && key.startsWith("metro-favorite-")) {
        throw new DOMException("O armazenamento está cheio.", "QuotaExceededError");
      }
      writeToStorage.call(this, key, storedText);
    };
  });
}
