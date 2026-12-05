import { expect, test } from "../fixtures/test";

test.describe("detalhes da estação (dados)", () => {
  test("mostra o estado de cada elevador da estação", async ({ page }) => {
    await page.goto("/lisboa/estacoes/marques-de-pombal");
    await page.getByRole("tab", { name: "Acessibilidade" }).click();

    const accessibilityPanel = page.getByRole("tabpanel");
    await expect(accessibilityPanel).toContainText("1 de 2 elevadores operacionais · 1 fora de serviço");
    await expect(accessibilityPanel.locator(".elevator-equipment__row")).toHaveCount(2);
    await expect(accessibilityPanel.locator(".elevator-equipment__row").nth(1)).toContainText("Fora de serviço");
  });

  test("avisa quando o estado dos elevadores não está disponível", async ({ page }) => {
    await page.route("**/api/elevators", (route) => route.fulfill({ status: 503, json: {} }));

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

  test("mostra a acessibilidade do Porto sem consultar elevadores", async ({ page }) => {
    const elevatorRequests: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("/api/elevators")) elevatorRequests.push(request.url());
    });

    await page.goto("/porto/estacoes/trindade");
    await page.getByRole("tab", { name: "Acessibilidade" }).click();

    await expect(page.getByRole("tabpanel")).toContainText("Cais e veículos nivelados");
    expect(elevatorRequests).toEqual([]);
  });
});
