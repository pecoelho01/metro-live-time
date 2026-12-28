import type { Page } from "@playwright/test";
import { lisbonStatusWithInterruptions, mockApiFailure, mockInterruptedLines } from "../fixtures/api-mocks";
import lisbonInterruptions from "../fixtures/data/lisboa/interruptions.json";
import { expect, SERVICE_HOURS_INSTANT, test } from "../fixtures/test";
import {
  ACTIVE_PREFERENCES,
  lineNotificationFailure,
  openLinesWithActiveNotifications,
  pushLossNotice,
  readWebPushPreferences,
} from "../helpers/web-push";

const STATUS_REFRESH_MS = 30_000;
const STALE_STATUS_NOTICE = "Não foi possível atualizar. Este é o último estado conhecido.";

function lineCard(page: Page, line: string) {
  return page.locator("article.status-card").filter({ hasText: `Linha ${line}` });
}

/** Retém os pedidos do estado até `release()`; `requested` indica que o primeiro já começou. */
async function holdStatus(page: Page, response: { status?: number; json: unknown }) {
  let release = () => {};
  const released = new Promise<void>((resolve) => { release = resolve; });
  const requested = page.waitForRequest("**/api/status");
  await page.route("**/api/status", async (route) => {
    await released;
    await route.fulfill(response);
  });
  return { requested, release };
}

function staleStatusNotice(page: Page) {
  return page.getByRole("status").filter({ hasText: STALE_STATUS_NOTICE });
}

async function expectUnavailableHistory(page: Page, line: string) {
  const history = lineCard(page, line).locator(".status-history");
  await expect(history).toHaveText("Histórico indisponível");
}

/** Uma linha sem dados não é apresentada como perturbada. */
async function expectNoData(page: Page, lines: string[]) {
  for (const line of lines) {
    await expect(lineCard(page, line)).toContainText("Sem dados");
    await expect(lineCard(page, line)).not.toHaveClass(/disrupted/);
    await expect(lineCard(page, line)).toHaveClass(/no-data/);
  }
}

function statusLedColor(page: Page, line: string) {
  return lineCard(page, line).locator(".status-led").evaluate((led) => getComputedStyle(led).backgroundColor);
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
    await expectNoData(page, ["Azul", "Amarela", "Verde", "Vermelha"]);
  });

  test("trata uma resposta 200 inválida como uma falha", async ({ page }) => {
    await page.route("**/api/status", (route) => route.fulfill({ json: { resposta: "Serviço indisponível" } }));

    await page.goto("/lisboa/linhas");

    await expect(page.getByText("Não foi possível consultar o estado atual.")).toBeVisible();
    await expectNoData(page, ["Azul", "Amarela", "Verde", "Vermelha"]);
  });

  test("mostra \"Sem dados\" só na linha em falta, com um indicador neutro", async ({ page }) => {
    const resposta = { azul: "Ok", amarela: "Circulação interrompida", vermelha: "Ok" };
    await page.route("**/api/status", (route) => route.fulfill({ json: { resposta, codigo: "200" } }));

    await page.goto("/lisboa/linhas");

    await expect(lineCard(page, "Azul")).toContainText("Operacional");
    await expect(lineCard(page, "Azul")).not.toHaveClass(/no-data/);
    await expect(lineCard(page, "Amarela")).toHaveClass(/disrupted/);
    await expectNoData(page, ["Verde"]);
    const noDataColor = await statusLedColor(page, "Verde");
    expect(noDataColor).not.toBe(await statusLedColor(page, "Azul"));
    expect(noDataColor).not.toBe(await statusLedColor(page, "Amarela"));
  });

  test("avisa que o estado não foi atualizado e retira o aviso quando recupera", async ({ page }) => {
    await page.clock.install({ time: SERVICE_HOURS_INSTANT });
    await page.goto("/lisboa/linhas");
    await expect(lineCard(page, "Verde")).toContainText("Operacional");
    await expect(staleStatusNotice(page)).toHaveCount(0);

    await mockApiFailure(page, "status");
    await page.clock.runFor(STATUS_REFRESH_MS);
    await expect(staleStatusNotice(page)).toBeVisible();
    await expect(lineCard(page, "Verde")).toContainText("Operacional");

    // Durante a tentativa automática seguinte, nem o aviso nem o botão mudam.
    const { requested, release } = await holdStatus(page, { json: lisbonStatusWithInterruptions(["verde"]) });
    await page.clock.runFor(STATUS_REFRESH_MS);
    await requested;
    await expect(staleStatusNotice(page)).toBeVisible();
    await expect(page.getByRole("button", { name: "Atualizar", exact: true })).toBeEnabled();

    release();
    await expect(lineCard(page, "Verde")).toContainText("Circulação interrompida");
    await expect(staleStatusNotice(page)).toHaveCount(0);
  });

  test("Atualizar mostra o progresso e avisa quando falha", async ({ page }) => {
    await page.goto("/lisboa/linhas");
    await expect(lineCard(page, "Azul")).toContainText("Operacional");
    const { requested, release } = await holdStatus(page, { status: 503, json: { error: "Indisponível" } });

    await page.getByRole("button", { name: "Atualizar", exact: true }).click();
    await requested;
    await expect(page.getByRole("button", { name: "A atualizar…" })).toBeDisabled();
    await expect(lineCard(page, "Azul")).toContainText("Operacional");

    release();
    await expect(staleStatusNotice(page)).toBeVisible();
    await expect(page.getByRole("button", { name: "Atualizar", exact: true })).toBeEnabled();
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

test.describe("alertas de uma linha (dados)", () => {
  test("avisa quando a alteração falha e retira o aviso quando uma nova tentativa resulta", async ({ page }) => {
    await openLinesWithActiveNotifications(page);
    await expect(lineNotificationFailure(page, "Azul")).toHaveCount(0);
    await page.route("**/api/web/notifications", (route) => route.fulfill({ status: 500 }), { times: 1 });
    const azulBell = page.getByRole("button", { name: "Desativar alertas da Linha Azul" });

    await azulBell.click();
    await expect(lineNotificationFailure(page, "Azul")).toBeVisible();
    await expect(azulBell).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".notice")).toHaveCount(1);
    await expect(pushLossNotice(page)).toHaveCount(0);
    expect(await readWebPushPreferences(page)).toEqual(ACTIVE_PREFERENCES);

    await azulBell.click();
    await expect(page.getByRole("button", { name: "Ativar alertas da Linha Azul", exact: true })).toBeEnabled();
    await expect(lineNotificationFailure(page, "Azul")).toHaveCount(0);
  });

  test("sem rede, a falha aparece em português e só no cartão dessa linha", async ({ page }) => {
    await openLinesWithActiveNotifications(page);
    await page.route("**/api/web/notifications", (route) => route.abort("internetdisconnected"));

    await page.getByRole("button", { name: "Ativar alertas da Linha Amarela", exact: true }).click();

    await expect(lineCard(page, "Amarela").locator(".notice")).toHaveText(
      "Não foi possível guardar a alteração dos alertas da Linha Amarela.",
    );
    await expect(page.locator(".notice")).toHaveCount(1);
    await expect(page.getByText("Failed to fetch")).toHaveCount(0);
  });

  test("não mostra uma falha que aconteceu ao abrir a página", async ({ page }) => {
    await mockApiFailure(page, "webNotifications");
    const failedRequest = page.waitForResponse("**/api/web/notifications");
    await openLinesWithActiveNotifications(page);
    await failedRequest;

    await expect(page.locator(".notice")).toHaveCount(0);
  });
});
