import type { Page } from "@playwright/test";
import type { FavoriteGroup, FavoriteGroupsDocument } from "@/app/(metro)/[network]/home/lib/favorite-groups";
import type { NetworkId } from "@/app/lib/metro/types";

const SEEDED_FLAG_KEY = "e2e-storage-seeded";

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

export function networkFavoriteGroups(networkId: NetworkId, groups: FavoriteGroup[]) {
  const favoriteGroupsDocument: FavoriteGroupsDocument = {
    version: 1,
    groups,
    ungroupedStationCodes: [],
    ungroupedStationDirections: {},
  };
  return { [favoriteGroupsStorageKey(networkId)]: JSON.stringify(favoriteGroupsDocument) };
}

export function lisbonFavoriteGroups(groups: FavoriteGroup[]) {
  return networkFavoriteGroups("lisbon", groups);
}

/** O grupo por defeito, que a aplicação cria sempre. */
export function defaultFavoriteGroup(stationCodes: string[]): FavoriteGroup {
  return { id: "my-favorites", name: "Os meus favoritos", stationCodes };
}

export function homeFavoriteGroup(stationCodes: string[], stationDirections?: Record<string, string>): FavoriteGroup {
  return { id: "casa", name: "Casa", stationCodes, stationDirections };
}

/** Lê os grupos de favoritos que a aplicação guardou, para confirmar o que fica no browser. */
export async function readFavoriteGroups(page: Page, networkId: NetworkId = "lisbon"): Promise<FavoriteGroup[]> {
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
