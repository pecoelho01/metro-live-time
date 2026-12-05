import type { Locator, Page } from "@playwright/test";

const FIRST_YELLOW_TRAIN_NAME = "Amarela, sentido Odivelas";

export function mapTrains(page: Page): Locator {
  return page.locator(".network-map__svg .metro-map-train");
}

export function trainDetails(page: Page): Locator {
  return page.getByRole("complementary", { name: "Detalhes do metro" });
}

export function stationDetails(page: Page, stationName: string): Locator {
  return page.getByRole("complementary", { name: `Estação ${stationName}` });
}

/** O centro do grupo da estação inclui o nome; o clique tem de cair no círculo da estação. */
export function stationHitArea(page: Page, stationName: string): Locator {
  return page.getByRole("button", { name: `Estação ${stationName}` }).locator(".map-hitbox");
}

/**
 * Os comboios seguintes do mesmo sentido ficam parados no terminal, uns por cima dos outros, por isso o clique
 * vai para o último desenhado, que é o que fica por cima.
 */
export async function clickYellowTrain(page: Page) {
  await page.getByRole("button", { name: FIRST_YELLOW_TRAIN_NAME }).last().click();
}

export async function openTrainDetailsWithKeyboard(page: Page) {
  await page.getByRole("button", { name: FIRST_YELLOW_TRAIN_NAME }).first().focus();
  await page.keyboard.press("Enter");
}
