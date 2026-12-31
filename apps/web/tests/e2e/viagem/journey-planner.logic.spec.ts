import {
  CLOSED_WAITING_RESPONSE,
  EMPTY_WAITING_RESPONSE,
  mockDistantPlace,
  mockPlacesNotConfigured,
} from "../fixtures/api-mocks";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/test";
import { destinationOptions, planJourney, planJourneyToOceanario, PLANNER_MAINTENANCE_REASON } from "../helpers/journey";

const CACILHAS_COORDINATES = "38.6877,-9.1485";
const CAIS_DO_SODRE_COORDINATES = "38.7056,-9.1442";
const CABO_DA_ROCA_COORDINATES = "38.7804,-9.4989";
const MARQUES_DE_POMBAL_COORDINATES = "38.7246,-9.15";
// Janeiro em Lisboa (UTC+0): já sem comboios da linha Vermelha no transbordo, e com o metro fechado.
const LAST_TRAINS_INSTANT = new Date("2026-01-15T00:55:00Z");
const CLOSED_METRO_INSTANT = new Date("2026-01-15T03:00:00Z");

test.describe("planeador de viagem (dados)", () => {
  test.skip(true, PLANNER_MAINTENANCE_REASON);

  test("calcula o transbordo e a saída recomendada", async ({ page }) => {
    await planJourneyToOceanario(page);

    await expect(page.locator(".journey-summary__meta")).toContainText("1 transbordos");
    await expect(page.locator(".journey-leg")).toHaveCount(2);
    await expect(page.locator(".journey-leg").first()).toContainText("Marquês de Pombal");
    await expect(page.locator(".journey-leg").last()).toContainText("Transbordo para a linha Vermelha");
    await expect(page.locator(".journey-access")).toContainText("Saída principal");
  });

  test("usa os tempos reais da estação de partida", async ({ page }) => {
    await planJourneyToOceanario(page);

    await expect(page.locator(".journey-upcoming-trains").first()).toHaveClass(/live/);
    await expect(page.locator(".journey-upcoming-trains").first()).toContainText("Tempo real");
  });

  test("pede para escolher um destino da lista quando o texto não corresponde a nada", async ({ page }) => {
    await page.goto("/lisboa/viagem");
    await page.getByLabel("Estação de início").selectOption({ label: "Marquês de Pombal" });
    await page.getByRole("combobox", { name: "Para onde vais?" }).fill("Sítio inventado");
    await page.getByRole("combobox", { name: "Para onde vais?" }).press("Escape");
    await page.getByRole("button", { name: "Pesquisar viagem" }).click();

    await expect(page.locator(".journey-error"))
      .toHaveText("Seleciona um destino da lista de sugestões antes de pesquisar a viagem.");
  });

  test("continua a sugerir estações quando a pesquisa de locais não está configurada", async ({ page }) => {
    await mockPlacesNotConfigured(page);

    await page.goto("/lisboa/viagem");
    await page.getByRole("combobox", { name: "Para onde vais?" }).fill("Alameda");

    await expect(page.getByRole("status").filter({ hasText: "A pesquisa de locais ainda não está configurada." }))
      .toBeVisible();
    await expect(destinationOptions(page).getByRole("option", { name: /Alameda/ }))
      .toBeVisible();
  });

  test("pede pelo menos 3 caracteres para procurar locais", async ({ page }) => {
    await page.goto("/lisboa/viagem");

    await page.getByRole("combobox", { name: "Para onde vais?" }).fill("x");

    await expect(page.getByText("Escreve pelo menos 3 caracteres para procurar locais.")).toBeVisible();
  });

  test("leva ao terminal fluvial do Cais do Sodré um destino longe do metro", async ({ page }) => {
    await mockDistantPlace(page, "cacilhas");

    await planJourney(page, { origin: "Marquês de Pombal", destinationQuery: "Cacilhas", destinationOption: /Cacilhas/ });

    await expect(page.locator(".journey-summary h2")).toHaveText("Marquês de Pombal → Terminal Fluvial de Cacilhas");
    await expect(page.locator(".journey-leg").last()).toContainText("Cais do Sodré");
    await expect(page.locator(".journey-access")).toContainText("Saída · Cais do Sodré");
    await expect(page.locator(".journey-summary__meta")).toContainText("m de metro");
    await expectFerryConnection(page);
  });

  test("indica só o barco quando a partida já é a interface", async ({ page }) => {
    await mockDistantPlace(page, "cacilhas");

    await planJourney(page, { origin: "Cais do Sodré", destinationQuery: "Cacilhas", destinationOption: /Cacilhas/ });

    await expect(page.locator(".journey-summary__meta")).toContainText("Sem troço de metro");
    await expect(page.locator(".journey-leg")).toHaveCount(0);
    await expectFerryConnection(page);
  });

  test("manda para o Google Maps um destino longe do metro sem ligação conhecida", async ({ page }) => {
    await mockDistantPlace(page, "caboDaRoca");

    await planJourney(page, { origin: "Marquês de Pombal", destinationQuery: "Cabo da Roca", destinationOption: /Cabo da Roca/ });

    await expect(page.locator(".journey-summary h2")).toHaveText("Marquês de Pombal → Cabo da Roca");
    await expect(page.locator(".journey-leg")).toHaveCount(0);
    await expect(page.getByText("Não existe uma ligação intermédia suficientemente segura para este destino."))
      .toBeVisible();
    const transitLink = page.getByRole("link", { name: "Ver percurso completo no Google Maps" });
    await expect(transitLink).toHaveAttribute("target", "_blank");
    const transitDirections = await mapsDirections(transitLink.getAttribute("href"));
    expect(transitDirections.get("travelmode")).toBe("transit");
    expect(transitDirections.get("origin")).toBe(MARQUES_DE_POMBAL_COORDINATES);
    expect(transitDirections.get("destination")).toBe(CABO_DA_ROCA_COORDINATES);
  });

  test("sugere ir a pé quando a estação de partida é a mais conveniente", async ({ page }) => {
    await planJourney(page, {
      origin: "Marquês de Pombal",
      destinationQuery: "Marquês de Pombal",
      destinationOption: /Marquês de Pombal/,
    });

    await expect(page.getByText("Já estás na estação mais conveniente: Marquês de Pombal")).toBeVisible();
    await expect(page.locator(".journey-leg")).toHaveCount(0);
    await expect(page.locator(".journey-summary__meta")).toContainText("0 estações · 0 transbordos");
    // Sem metro, só aparece a saída, sem a entrada na estação.
    await expect(page.locator(".journey-access")).not.toContainText("Entrada ·");
    await expect(page.getByRole("link", { name: "Ver percurso pedonal no mapa" })).toBeVisible();
  });

  test("planeia uma viagem no Porto com estimativas, sem pedir tempos reais", async ({ page }) => {
    const waitingRequests: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("/api/waiting/")) waitingRequests.push(request.url());
    });

    await planJourney(page, {
      plannerPath: "/porto/viagem",
      origin: "Trindade",
      destinationQuery: "Bolhao",
      destinationOption: /Bolhao/,
    });

    await expect(page.locator(".journey-summary h2")).toHaveText("Trindade → Bolhao");
    const upcomingTrains = page.locator(".journey-upcoming-trains").first();
    await expect(upcomingTrains).toHaveClass(/estimated/);
    await expect(upcomingTrains).toContainText("Estimativa por horário/intervalo");
    expect(waitingRequests).toEqual([]);
  });

  test("avisa que o metro de Lisboa está fechado, sem horas nem esperas", async ({ page }) => {
    await page.route("**/api/waiting/*", (route) => route.fulfill({ json: EMPTY_WAITING_RESPONSE }));
    await page.clock.setFixedTime(CLOSED_METRO_INSTANT);

    await planJourneyToOceanario(page);

    await expectClosedMetro(page, "Marquês de Pombal");
  });

  test("com a circulação encerrada ao meio-dia, avisa que o metro está fechado", async ({ page }) => {
    await page.route("**/api/waiting/*", (route) => route.fulfill({ json: CLOSED_WAITING_RESPONSE }));

    await planJourneyToOceanario(page);

    await expectClosedMetro(page, "Marquês de Pombal");
  });

  test("avisa que o metro do Porto está fechado, sem horas nem esperas", async ({ page }) => {
    await page.clock.setFixedTime(CLOSED_METRO_INSTANT);

    await planJourney(page, {
      plannerPath: "/porto/viagem",
      origin: "Trindade",
      destinationQuery: "Bolhao",
      destinationOption: /Bolhao/,
    });

    await expectClosedMetro(page, "Trindade");
  });

  test("avisa que não há ligação quando falta o comboio do transbordo", async ({ page }) => {
    await page.route("**/api/waiting/*", (route) => route.fulfill({ json: EMPTY_WAITING_RESPONSE }));
    await page.clock.setFixedTime(LAST_TRAINS_INSTANT);

    await planJourneyToOceanario(page);

    const notice = page.getByRole("status").filter({ hasText: "Já não há ligação pela linha Vermelha" });
    await expect(notice)
      .toContainText("Quando chegares a Saldanha, não há comboios da linha Vermelha, sentido Aeroporto.");
    await expect(page.locator(".journey-summary__meta strong")).toHaveText("Sem comboios");
    await expect(page.locator(".journey-upcoming-trains")).toHaveCount(0);
    await expect(page.locator(".journey-leg")).toHaveCount(0);
  });
});

async function expectClosedMetro(page: Page, stationName: string) {
  const notice = page.getByRole("status").filter({ hasText: "O metro está fechado" });
  await expect(notice).toContainText(/A esta hora não há comboios da linha .+, sentido /);
  await expect(notice).toContainText(`em ${stationName}.`);
  await expect(page.locator(".journey-summary__meta strong")).toHaveText("Metro fechado");
  await expect(page.locator(".journey-upcoming-trains")).toHaveCount(0);
  await expect(page.locator(".journey-leg")).toHaveCount(0);
}

async function expectFerryConnection(page: Page) {
  await expect(page.locator(".journey-transit-card")).toContainText("A partir de Cais do Sodré, segue para: terminal fluvial.");
  await expect(page.getByRole("link", { name: "Ver percurso pedonal no mapa" })).toHaveCount(0);
  const transitLink = page.getByRole("link", { name: "Ver ligação no Google Maps" });
  await expect(transitLink).toHaveAttribute("target", "_blank");
  const transitDirections = await mapsDirections(transitLink.getAttribute("href"));
  expect(transitDirections.get("travelmode")).toBe("transit");
  expect(transitDirections.get("origin")).toBe(CAIS_DO_SODRE_COORDINATES);
  expect(transitDirections.get("destination")).toBe(CACILHAS_COORDINATES);
}

/** Os links do Google Maps levam a origem, o destino e o meio de transporte nos parâmetros. */
async function mapsDirections(hrefPromise: Promise<string | null>) {
  const href = await hrefPromise;
  expect(href).toMatch(/^https:\/\/www\.google\.com\/maps\/dir\/\?/);
  return new URL(href ?? "").searchParams;
}
