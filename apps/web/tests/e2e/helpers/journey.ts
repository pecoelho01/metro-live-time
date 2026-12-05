import type { Page } from "@playwright/test";

/** A lista de sugestões do destino; a lista de estações de início também tem opções com os mesmos nomes. */
export function destinationOptions(page: Page) {
  return page.getByRole("listbox", { name: "Sugestões de destino" });
}

/** Marquês de Pombal → Oceanário (local do Google): obriga a um transbordo para a linha Vermelha. */
export async function planJourneyToOceanario(page: Page) {
  await page.goto("/lisboa/viagem");
  await page.getByLabel("Estação de início").selectOption({ label: "Marquês de Pombal" });
  await page.getByRole("combobox", { name: "Para onde vais?" }).fill("Oceanário");
  await destinationOptions(page).getByRole("option", { name: /Oceanário de Lisboa/ }).click();
  await page.getByRole("button", { name: "Pesquisar viagem" }).click();
}
