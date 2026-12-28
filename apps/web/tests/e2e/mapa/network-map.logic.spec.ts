import { mockApiFailure } from "../fixtures/api-mocks";
import { expect, SERVICE_HOURS_INSTANT, test } from "../fixtures/test";
import { stationDetails, stationHitArea, trainDetails } from "../helpers/map";

const FOLLOWED_TRAIN_PATH = "/lisboa/mapa?comboio=Amarela%7Ctoward-start%7COD%7C1A&estacao=MP";
const ONE_MINUTE_MS = 60_000;
/** Larguras de tablet entre os breakpoints de 760 e 860 px, em que o resumo passa a duas colunas. */
const TABLET_WIDTHS_PX = [761, 768, 820, 860];
const TABLET_HEIGHT_PX = 1024;

test.describe("mapa da rede (dados)", () => {
  test("resume os comboios e os elevadores da rede", async ({ page }) => {
    await page.goto("/lisboa/mapa");

    const dashboard = page.getByRole("region", { name: "Resumo operacional" });
    await expect(dashboard.locator(".map-live-metric")).toContainText("12comboios");
    await expect(dashboard.locator(".map-elevator-metric")).toContainText("4/5");
    await expect(dashboard.locator(".map-elevator-metric")).toContainText("80%");
    await expect(dashboard).toContainText("Atualizado às 12:00");
  });

  for (const width of TABLET_WIDTHS_PX) {
    test(`mostra as frequências das linhas sem sobreposição a ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: TABLET_HEIGHT_PX });
      await page.goto("/lisboa/mapa");

      const frequencies = page.locator(".map-frequency-pill");
      await expect(frequencies).toHaveText([/Azul/, /Amarela/, /Verde/, /Vermelha/]);
      const overflowingLines = await frequencies.evaluateAll((pills) => (
        pills.filter((pill) => pill.scrollWidth > pill.clientWidth).map((pill) => pill.textContent)
      ));
      expect(overflowingLines, "linhas com o conteúdo mais largo do que o seu espaço").toEqual([]);
    });
  }

  test("expõe as estações e os comboios num grupo com nome", async ({ page }) => {
    await page.goto("/lisboa/mapa");

    const map = page.getByRole("group", { name: "Mapa do metro em tempo real" });
    await expect(map.getByRole("button", { name: "Estação Alameda" })).toBeVisible();
    await expect(map.getByRole("button", { name: "Amarela, sentido Odivelas" }).first()).toBeVisible();
  });

  test("segue o comboio indicado no endereço e filtra a sua linha", async ({ page }) => {
    await page.goto(FOLLOWED_TRAIN_PATH);

    await expect(trainDetails(page)).toContainText("Odivelas");
    await expect(page.locator(".network-map__filters").getByRole("button", { name: "Amarela" }))
      .toHaveAttribute("aria-pressed", "true");
  });

  test("não reabre o comboio seguido nem repõe o filtro depois de o utilizador o fechar", async ({ page }) => {
    await page.clock.install({ time: SERVICE_HOURS_INSTANT });
    await page.goto(FOLLOWED_TRAIN_PATH);
    await expect(trainDetails(page)).toBeVisible();

    await page.getByRole("button", { name: "Fechar detalhes" }).click();
    const allLinesFilter = page.locator(".network-map__filters").getByRole("button", { name: "Todos" });
    await allLinesFilter.click();
    await stationHitArea(page, "Alameda").click();
    await expect(stationDetails(page, "Alameda")).toBeVisible();

    const dashboard = page.getByRole("region", { name: "Resumo operacional" });
    await page.clock.runFor(ONE_MINUTE_MS);
    await expect(dashboard).toContainText("Atualizado às 12:01");

    await expect(trainDetails(page)).toBeHidden();
    await expect(stationDetails(page, "Alameda")).toBeVisible();
    await expect(allLinesFilter).toHaveAttribute("aria-pressed", "true");
  });

  test("avisa quando os comboios em tempo real não estão disponíveis", async ({ page }) => {
    await mockApiFailure(page, "waiting");

    await page.goto("/lisboa/mapa");

    await expect(page.getByText("Não foi possível carregar os comboios em tempo real.")).toBeVisible();
    await expect(page.getByText("Não foi possível atualizar")).toBeVisible();
  });

  test("avisa quando a estatística dos elevadores falha", async ({ page }) => {
    await mockApiFailure(page, "elevators");

    await page.goto("/lisboa/mapa");

    await expect(page.locator(".map-dashboard-card--elevators")).toContainText("Estado indisponível");
  });

  test("explica que o mapa em tempo real não existe no Porto", async ({ page }) => {
    await page.goto("/porto/mapa");

    await expect(page.getByText("O mapa em tempo real está disponível apenas para o Metro de Lisboa.")).toBeVisible();
  });
});
