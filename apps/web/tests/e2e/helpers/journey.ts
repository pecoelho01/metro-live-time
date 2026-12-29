import type { Page } from "@playwright/test";

/** Motivo para ignorar os testes do planeador enquanto `/viagem` mostra o guia para ligar um assistente de IA. */
export const PLANNER_MAINTENANCE_REASON = "o planeador de viagem está em manutenção";

interface PlannedJourney {
  /** Caminho do planeador da rede, por exemplo `/porto/viagem`. */
  plannerPath?: string;
  origin: string;
  destinationQuery: string;
  destinationOption: RegExp;
}

/** A lista de sugestões do destino; a lista de estações de início também tem opções com os mesmos nomes. */
export function destinationOptions(page: Page) {
  return page.getByRole("listbox", { name: "Sugestões de destino" });
}

export async function planJourney(page: Page, journey: PlannedJourney) {
  await page.goto(journey.plannerPath ?? "/lisboa/viagem");
  await page.getByLabel("Estação de início").selectOption({ label: journey.origin });
  await page.getByRole("combobox", { name: "Para onde vais?" }).fill(journey.destinationQuery);
  await destinationOptions(page).getByRole("option", { name: journey.destinationOption }).click();
  await page.getByRole("button", { name: "Pesquisar viagem" }).click();
}

/** Marquês de Pombal → Oceanário (local do Google): obriga a um transbordo para a linha Vermelha. */
export async function planJourneyToOceanario(page: Page) {
  await planJourney(page, {
    origin: "Marquês de Pombal",
    destinationQuery: "Oceanário",
    destinationOption: /Oceanário de Lisboa/,
  });
}
