import type { Page } from "@playwright/test";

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

export function lisbonFavoriteGroups(groups: { id: string; name: string; stationCodes: string[] }[]) {
  const favoriteGroupsDocument = { version: 1, groups, ungroupedStationCodes: [], ungroupedStationDirections: {} };
  return { "metro-favorite-groups-lisbon": JSON.stringify(favoriteGroupsDocument) };
}
