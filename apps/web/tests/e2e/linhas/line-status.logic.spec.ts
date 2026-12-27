import type { Page } from "@playwright/test";
import { mockApiFailure, mockInterruptedLines } from "../fixtures/api-mocks";
import lisbonInterruptions from "../fixtures/data/lisboa/interruptions.json";
import { expect, test } from "../fixtures/test";

function lineCard(page: Page, line: string) {
  return page.locator("article.status-card").filter({ hasText: `Linha ${line}` });
}

async function expectUnavailableHistory(page: Page, line: string) {
  const history = lineCard(page, line).locator(".status-history");
  await expect(history).toHaveText("Histórico indisponível");
}

test.describe("estado das linhas (dados)", () => {
  test("mostra as quatro linhas operacionais com o histórico de interrupções", async ({ page }) => {
    await page.goto("/lisboa/linhas");

    await expect(page.locator("article.status-card")).toHaveCount(4);
    await expect(lineCard(page, "Azul")).toContainText("Operacional");
    const amarelaHistory = lineCard(page, "Amarela").locator(".status-history");
    await expect(amarelaHistory).toContainText("24 h1interrupção");
    await expect(amarelaHistory).toContainText("30 dias3interrupções");
  });

  test("mostra zero quando não houve interrupções", async ({ page }) => {
    await page.goto("/lisboa/linhas");

    const verdeHistory = lineCard(page, "Verde").locator(".status-history");
    await expect(verdeHistory).toContainText("24 h0interrupções");
    await expect(verdeHistory).toContainText("7 dias0interrupções");
  });

  test("destaca a linha com a circulação interrompida", async ({ page }) => {
    await mockInterruptedLines(page, ["verde"]);

    await page.goto("/lisboa/linhas");

    await expect(lineCard(page, "Verde")).toHaveClass(/disrupted/);
    await expect(lineCard(page, "Verde")).toContainText("Circulação interrompida");
    await expect(lineCard(page, "Azul")).not.toHaveClass(/disrupted/);
  });

  test("avisa quando o estado da rede não está disponível", async ({ page }) => {
    await mockApiFailure(page, "status");

    await page.goto("/lisboa/linhas");

    await expect(page.getByText("Não foi possível consultar o estado atual.")).toBeVisible();
    await expect(lineCard(page, "Azul")).toContainText("Indisponível");
  });

  test("continua a mostrar o estado quando o histórico falha", async ({ page }) => {
    await mockApiFailure(page, "interruptions");

    await page.goto("/lisboa/linhas");

    for (const line of ["Azul", "Amarela", "Verde", "Vermelha"]) {
      await expect(lineCard(page, line)).toContainText("Operacional");
      await expectUnavailableHistory(page, line);
    }
  });

  test("não mostra zeros quando a resposta do histórico é inválida", async ({ page }) => {
    await page.route("**/api/interruptions", (route) => route.fulfill({ json: { lines: null } }));

    await page.goto("/lisboa/linhas");

    await expect(lineCard(page, "Azul")).toContainText("Operacional");
    await expectUnavailableHistory(page, "Azul");
  });

  test("não mostra zeros numa linha ausente do histórico", async ({ page }) => {
    const { Amarela } = lisbonInterruptions.lines;
    await page.route("**/api/interruptions", (route) => (
      route.fulfill({ json: { ...lisbonInterruptions, lines: { Amarela } } })
    ));

    await page.goto("/lisboa/linhas");

    await expect(lineCard(page, "Amarela").locator(".status-history")).toContainText("24 h1interrupção");
    await expectUnavailableHistory(page, "Azul");
  });

  test("mostra linhas estimadas no Porto, sem pedir o estado em tempo real", async ({ page }) => {
    const statusRequests: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("/api/status") || request.url().includes("/api/interruptions")) {
        statusRequests.push(request.url());
      }
    });

    await page.goto("/porto/linhas");
    // Provar que um pedido não acontece exige esperar pela rede parada.
    await page.waitForLoadState("networkidle");

    await expect(page.locator("article.status-card--estimated").first()).toContainText("Estimado");
    expect(statusRequests).toEqual([]);
  });
});
