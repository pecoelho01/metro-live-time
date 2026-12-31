import { createDepartureGroups, formatWait } from "@/app/(metro)/[network]/lib/departures";
import { getNetworkById } from "@/app/lib/metro/config";
import { CLOSED_WAITING_RESPONSE, mockApiFailure, mockInterruptedLines } from "../fixtures/api-mocks";
import { expect, SERVICE_HOURS_INSTANT, test } from "../fixtures/test";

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

  test("as estimativas seguem o horário oficial, com o destino de cada comboio", async ({ page }) => {
    // O valor esperado vem da tabela, para o teste não mudar quando o Metro publica um horário novo.
    const lisbon = getNetworkById("lisbon");
    const station = lisbon.stations.find(({ name }) => name === "Marquês de Pombal")!;
    const expected = createDepartureGroups([], station, lisbon, SERVICE_HOURS_INSTANT)
      .find((group) => group.directionKey === "Amarela toward-start")!;
    await page.clock.setFixedTime(SERVICE_HOURS_INSTANT);
    await mockApiFailure(page, "waiting");

    await page.goto(MARQUES_DE_POMBAL_PATH);

    const direction = page.locator("article.direction").filter({ hasText: `Sentido - ${expected.destination}` });
    await expect(direction.locator(".source-badge")).toHaveText("Estimado");
    await expect(direction.locator(".time")).toHaveText(expected.trains.map(formatWait));
  });

  test("mostra só estimativas quando a resposta de tempos é inválida", async ({ page }) => {
    await page.route("**/api/waiting/*", (route) => route.fulfill({ json: { resposta: "Serviço encerrado" } }));

    await page.goto(MARQUES_DE_POMBAL_PATH);

    await expect(page.getByText("Sem dados em tempo real. A mostrar estimativas por horário/intervalo.")).toBeVisible();
    await expect(page.locator(".source-badge").first()).toHaveText("Estimado");
    await expect(page.locator(".source-badge").filter({ hasText: "Tempo real" })).toHaveCount(0);
  });

  test("com a circulação encerrada, diz que o metro está fechado sem estimativas", async ({ page }) => {
    await page.route("**/api/waiting/*", (route) => route.fulfill({ json: CLOSED_WAITING_RESPONSE }));

    await page.goto(MARQUES_DE_POMBAL_PATH);

    await expect(page.getByText("Metro encerrado.")).toBeVisible();
    await expect(page.locator("article.direction")).toHaveCount(0);
    await expect(page.getByText("A mostrar estimativas")).toHaveCount(0);
  });

  test("não avisa de perturbações numa linha sem estado", async ({ page }) => {
    await page.route("**/api/status", (route) => (
      route.fulfill({ json: { resposta: { amarela: "Circulação interrompida", azul: "Ok" }, codigo: "200" } })
    ));

    await page.goto("/lisboa");

    const disruptionWarning = page.locator(".line-disruption-warning");
    await expect(disruptionWarning).toContainText("Linha Amarela");
    await expect(disruptionWarning).not.toContainText("Linha Verde");
  });

  test("avisa quando uma linha tem a circulação interrompida", async ({ page }) => {
    await mockInterruptedLines(page, ["vermelha"]);

    await page.goto("/lisboa");

    const disruptionWarning = page.locator(".line-disruption-warning");
    await expect(disruptionWarning.getByRole("heading", { name: "Há perturbações na rede" })).toBeVisible();
    await expect(disruptionWarning).toContainText("Linha Vermelha");
    await expect(disruptionWarning).not.toContainText("Linha Azul");
  });

  test("avisa na página de uma estação da linha interrompida", async ({ page }) => {
    await mockInterruptedLines(page, ["amarela"]);

    await page.goto("/lisboa/estacoes/cidade-universitaria");

    const disruptionWarning = page.locator(".results .line-disruption-warning");
    await expect(disruptionWarning).toBeVisible();
    await expect(disruptionWarning).toContainText("Linha Amarela");
  });

  test("numa estação com várias linhas, avisa só das linhas dessa estação", async ({ page }) => {
    await mockInterruptedLines(page, ["amarela", "verde"]);

    await page.goto(MARQUES_DE_POMBAL_PATH);

    const disruptionWarning = page.locator(".results .line-disruption-warning");
    await expect(disruptionWarning).toContainText("Linha Amarela");
    await expect(disruptionWarning).not.toContainText("Linha Verde");
  });

  test("não avisa na página de uma estação sem linhas afetadas", async ({ page }) => {
    await mockInterruptedLines(page, ["amarela"]);
    await page.goto("/lisboa");
    // O aviso no início confirma que o estado das linhas já chegou antes de abrir a estação.
    await expect(page.locator(".line-disruption-warning")).toContainText("Linha Amarela");

    await page.getByLabel("Escolher estação").selectOption({ label: "Alameda" });

    await expect(page.locator(".results").getByRole("heading", { name: "Alameda" })).toBeVisible();
    await expect(page.locator(".results .line-disruption-warning")).toHaveCount(0);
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
    // As linhas do Porto têm o estado "Estimado", que não pode ser apresentado como perturbação.
    await expect(page.locator(".results .line-disruption-warning")).toHaveCount(0);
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
