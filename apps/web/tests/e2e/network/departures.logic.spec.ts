import { mockApiFailure, mockInterruptedLines } from "../fixtures/api-mocks";
import { expect, test } from "../fixtures/test";

const MARQUES_DE_POMBAL_PATH = "/lisboa/estacoes/marques-de-pombal";

test.describe("partidas", () => {
  test("mostra os tempos reais por sentido", async ({ page }) => {
    await page.goto(MARQUES_DE_POMBAL_PATH);

    const odivelasDirection = page.locator("article.direction").filter({ hasText: "Sentido - Odivelas" });
    await expect(odivelasDirection.locator(".source-badge")).toHaveText("Tempo real");
    await expect(odivelasDirection.locator(".time").first()).toHaveText("1m 29s");
    await expect(page.locator("article.direction").filter({ hasText: "Sentido - Santa Apolónia" }).locator(".time").first())
      .toHaveText("Agora");
  });

  test("passa para estimativas quando a API de tempos falha", async ({ page }) => {
    await mockApiFailure(page, "waiting");

    await page.goto(MARQUES_DE_POMBAL_PATH);

    await expect(page.getByText("Sem dados em tempo real. A mostrar estimativas por horário/intervalo.")).toBeVisible();
    await expect(page.locator(".source-badge").first()).toHaveText("Estimado");
  });

  test("avisa quando uma linha tem a circulação interrompida", async ({ page }) => {
    await mockInterruptedLines(page, ["vermelha"]);

    await page.goto("/lisboa");

    const disruptionWarning = page.locator(".line-disruption-warning");
    await expect(disruptionWarning.getByRole("heading", { name: "Há perturbações na rede" })).toBeVisible();
    await expect(disruptionWarning).toContainText("Linha Vermelha");
    await expect(disruptionWarning).not.toContainText("Linha Azul");
  });

  test("bloqueia a pesquisa quando todas as linhas estão interrompidas", async ({ page }) => {
    await mockInterruptedLines(page, ["amarela", "azul", "verde", "vermelha"]);

    await page.goto("/lisboa");

    await expect(page.getByRole("heading", { name: "Metro de Lisboa fora de serviço" })).toBeVisible();
    await expect(page.getByLabel("Estação", { exact: true })).toBeHidden();
  });

  test("usa apenas estimativas no Porto, sem pedir tempos reais", async ({ page }) => {
    const waitingRequests: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("/api/waiting/")) waitingRequests.push(request.url());
    });

    await page.goto("/porto/estacoes/trindade");
    // Provar que um pedido não acontece exige esperar pela rede parada.
    await page.waitForLoadState("networkidle");

    await expect(page.locator(".source-badge").first()).toHaveText("Estimado");
    expect(waitingRequests).toEqual([]);
  });

  test("o início do Porto abre a estação escolhida com estimativas, sem pedir tempos reais", async ({ page }) => {
    const waitingRequests: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("/api/waiting/")) waitingRequests.push(request.url());
    });

    await page.goto("/porto");
    await expect(page.getByRole("heading", { name: "Próximos metros" })).toBeVisible();
    await page.getByLabel("Escolher estação").selectOption({ label: "Trindade" });

    await expect(page).toHaveURL(/\/porto\/estacoes\/trindade$/);
    await expect(page.getByRole("heading", { name: "Trindade" })).toBeVisible();
    await expect(page.locator(".source-badge").first()).toHaveText("Estimado");
    expect(waitingRequests).toEqual([]);
  });
});
