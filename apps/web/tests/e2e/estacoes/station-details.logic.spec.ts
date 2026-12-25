import { mockApiFailure } from "../fixtures/api-mocks";
import { expect, test } from "../fixtures/test";

const STATION_LINES = [
  { path: "/lisboa/estacoes/marques-de-pombal", lines: "Azul, Amarela" },
  { path: "/porto/estacoes/trindade", lines: "A, B, Bx, C, D, E, F" },
];

test.describe("detalhes da estação (dados)", () => {
  for (const { path, lines } of STATION_LINES) {
    test(`as linhas de ${path} têm nome para os leitores de ecrã`, async ({ page }) => {
      await page.goto(path);

      await expect(page.getByRole("img", { name: lines, exact: true })).toBeVisible();
    });
  }

  test("mostra o estado de cada elevador da estação", async ({ page }) => {
    await page.goto("/lisboa/estacoes/marques-de-pombal");
    await page.getByRole("tab", { name: "Acessibilidade" }).click();

    const accessibilityPanel = page.getByRole("tabpanel");
    await expect(accessibilityPanel).toContainText("1 de 2 elevadores operacionais · 1 fora de serviço");
    await expect(accessibilityPanel.locator(".elevator-equipment__row")).toHaveCount(2);
    await expect(accessibilityPanel.locator(".elevator-equipment__row").nth(1)).toContainText("Fora de serviço");
  });

  test("avisa quando o estado dos elevadores não está disponível", async ({ page }) => {
    await mockApiFailure(page, "elevators");

    await page.goto("/lisboa/estacoes/marques-de-pombal");
    await page.getByRole("tab", { name: "Acessibilidade" }).click();

    await expect(page.getByRole("tabpanel"))
      .toContainText("Não foi possível consultar o estado atual dos elevadores.");
  });

  test("mostra a página 404 para uma estação inexistente", async ({ page }) => {
    const response = await page.goto("/lisboa/estacoes/estacao-que-nao-existe");

    expect(response?.status()).toBe(404);
    await expect(page.getByRole("heading", { name: "Página não encontrada" })).toBeVisible();
  });

  for (const path of ["/lisboa/estacoes/MP", "/lisboa/estacoes/mp", "/porto/estacoes/P5726"]) {
    test(`mostra a página 404 quando o endereço usa o código da estação: ${path}`, async ({ page }) => {
      const response = await page.goto(path);

      expect(response?.status()).toBe(404);
      await expect(page.getByRole("heading", { name: "Página não encontrada" })).toBeVisible();
    });
  }

  test("mostra a acessibilidade do Porto sem consultar elevadores", async ({ page }) => {
    const elevatorRequests: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("/api/elevators")) elevatorRequests.push(request.url());
    });

    await page.goto("/porto/estacoes/trindade");
    // Provar que um pedido não acontece exige esperar pela rede parada.
    await page.waitForLoadState("networkidle");
    await page.getByRole("tab", { name: "Acessibilidade" }).click();

    await expect(page.getByRole("tabpanel")).toContainText("Cais e veículos nivelados");
    expect(elevatorRequests).toEqual([]);
  });

  test("Ver mapa e direções abre a localização com o link do Google Maps para a estação", async ({ page }) => {
    await page.goto("/lisboa/estacoes/marques-de-pombal");

    // O atalho "Ver mapa e direções" é um botão que abre o separador; o link externo está nesse separador.
    await page.locator(".station-location-shortcut").filter({ hasText: "Ver mapa e direções" })
      .getByRole("button", { name: "Ver localização de Marquês de Pombal" })
      .click();

    await expect(page.getByRole("tab", { name: "Localização" })).toHaveAttribute("aria-selected", "true");
    const mapsLink = page.getByRole("link", { name: "Abrir no Google Maps" });
    await expect(mapsLink).toHaveAttribute("href", "https://www.google.com/maps/search/?api=1&query=38.7246%2C-9.15");
    await expect(mapsLink).toHaveAttribute("target", "_blank");
  });

  test("Consultar informação oficial aponta para a página da estação no site do operador", async ({ page }) => {
    await page.goto("/lisboa/estacoes/marques-de-pombal");
    await page.getByRole("tab", { name: "Acessibilidade" }).click();

    const officialLink = page.getByRole("link", { name: "Consultar informação oficial" });
    await expect(officialLink).toHaveAttribute("href", "https://www.metrolisboa.pt/viajar/marques-de-pombal/");
    await expect(officialLink).toHaveAttribute("target", "_blank");
    await expect(officialLink).toHaveAttribute("rel", "noreferrer");
  });

  test("Consultar informação oficial no Porto aponta para a página de acessibilidade do operador", async ({ page }) => {
    await page.goto("/porto/estacoes/trindade");
    await page.getByRole("tab", { name: "Acessibilidade" }).click();

    await expect(page.getByRole("link", { name: "Consultar informação oficial" }))
      .toHaveAttribute("href", "https://www.metrodoporto.pt/pages/316");
  });
});
