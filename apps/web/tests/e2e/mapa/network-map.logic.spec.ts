import { mockApiFailure } from "../fixtures/api-mocks";
import { expect, test } from "../fixtures/test";
import { trainDetails } from "../helpers/map";

test.describe("mapa da rede (dados)", () => {
  test("resume os comboios e os elevadores da rede", async ({ page }) => {
    await page.goto("/lisboa/mapa");

    const dashboard = page.getByRole("region", { name: "Resumo operacional" });
    await expect(dashboard.locator(".map-live-metric")).toContainText("12comboios");
    await expect(dashboard.locator(".map-elevator-metric")).toContainText("4/5");
    await expect(dashboard.locator(".map-elevator-metric")).toContainText("80%");
    await expect(dashboard).toContainText("Atualizado às 12:00");
  });

  test("expõe as estações e os comboios num grupo com nome", async ({ page }) => {
    await page.goto("/lisboa/mapa");

    const map = page.getByRole("group", { name: "Mapa do metro em tempo real" });
    await expect(map.getByRole("button", { name: "Estação Alameda" })).toBeVisible();
    await expect(map.getByRole("button", { name: "Amarela, sentido Odivelas" }).first()).toBeVisible();
  });

  test("segue o comboio indicado no endereço e filtra a sua linha", async ({ page }) => {
    await page.goto("/lisboa/mapa?comboio=Amarela%7Ctoward-start%7COD%7C1A&estacao=MP");

    await expect(trainDetails(page)).toContainText("Odivelas");
    await expect(page.locator(".network-map__filters").getByRole("button", { name: "Amarela" }))
      .toHaveAttribute("aria-pressed", "true");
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
