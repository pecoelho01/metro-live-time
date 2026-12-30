import type { Locator, Page } from "@playwright/test";
import {
  EMPTY_SERVICE_STATUS_RESPONSE,
  mockApiFailure,
  mockServiceStatus,
  SERVICE_STATUS_RESPONSE,
} from "../fixtures/api-mocks";
import { expect, SERVICE_HOURS_INSTANT, test } from "../fixtures/test";

const SERVICE_STATUS_REFRESH_MS = 60_000;
const UNAVAILABLE_NOTICE = "Não foi possível consultar o estado das fontes de dados.";
const STALE_NOTICE = "Não foi possível atualizar. Este é o último estado conhecido.";

function serviceRow(page: Page, name: string) {
  return page.locator(".service-status__service").filter({ hasText: name });
}

function backgroundColor(element: Locator) {
  return element.evaluate((node) => getComputedStyle(node).backgroundColor);
}

/** A cor de `--subtle` no formato em que o browser devolve as cores calculadas. */
function resolvedSubtleColor(page: Page) {
  return page.locator("main").evaluate((main) => {
    const probe = main.appendChild(document.createElement("span"));
    probe.style.color = "var(--subtle)";
    const { color } = getComputedStyle(probe);
    probe.remove();
    return color;
  });
}

const FAILURES = [
  { name: "um 503", fail: (page: Page) => mockApiFailure(page, "serviceStatus") },
  {
    name: "um 404 em HTML",
    fail: (page: Page) => page.route("**/api/service-status", (route) => (
      route.fulfill({ status: 404, contentType: "text/html", body: "<!doctype html><p>Não encontrado</p>" })
    )),
  },
  {
    name: "um payload inválido",
    fail: (page: Page) => page.route("**/api/service-status", (route) => (
      route.fulfill({ json: { status: "operational" } })
    )),
  },
];

test.describe("estado das fontes de dados (dados)", () => {
  for (const { name, fail } of FAILURES) {
    test(`com ${name}, mostra o erro sem fontes nem incidentes`, async ({ page }) => {
      await fail(page);
      await page.goto("/status");

      await expect(page.getByText(UNAVAILABLE_NOTICE)).toBeVisible();
      await expect(page.locator(".service-status__service")).toHaveCount(0);
      await expect(page.getByRole("heading", { name: "Incidentes recentes" })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Atualizar", exact: true })).toBeEnabled();
    });
  }

  test("sem histórico, não mostra percentagens e usa o cinzento", async ({ page }) => {
    await mockServiceStatus(page, EMPTY_SERVICE_STATUS_RESPONSE);
    await page.goto("/status");

    await expect(page.getByRole("heading", { name: "Sem dados de uma ou mais fontes" })).toBeVisible();
    await expect(page.getByText("Disponibilidade: sem dados")).toHaveCount(3);
    await expect(page.getByText("Ainda não há histórico de incidentes.")).toBeVisible();
    await expect(page.locator("main")).not.toContainText("0%");
    await expect(page.locator("main")).not.toContainText("100%");

    const noDataColor = await backgroundColor(page.locator(".service-status__bars > span").first());
    expect(noDataColor).toBe(await resolvedSubtleColor(page));
    expect(noDataColor).not.toBe("rgba(0, 0, 0, 0)");
    const operationalSwatch = page.locator(".service-status__swatch[data-status='operational'] > span");
    expect(noDataColor).not.toBe(await backgroundColor(operationalSwatch));
  });

  test("uma disponibilidade abaixo de 100 não aparece como 100%", async ({ page }) => {
    await page.goto("/status");

    const waitingTimes = serviceRow(page, "Tempos de espera");
    await expect(waitingTimes).toContainText("99,96% de disponibilidade");
    await expect(waitingTimes).not.toContainText("100%");
    await expect(serviceRow(page, "Elevadores")).toContainText("100% de disponibilidade");
  });

  test.describe("num dispositivo com outro fuso", () => {
    test.use({ timezoneId: "Pacific/Kiritimati" });

    test("o incidente aberto aparece primeiro e em curso, com a hora de Lisboa", async ({ page }) => {
      await page.goto("/status");

      const incidents = page.locator(".service-status__incidents li");
      await expect(incidents).toHaveCount(2);
      await expect(incidents.first()).toContainText("Estado das linhas");
      await expect(incidents.first()).toContainText("Início: 15 de janeiro às 10:30");
      await expect(incidents.first()).toContainText("Em curso");
      await expect(incidents.last()).toContainText("Fim: 3 de dezembro às 09:25");
    });
  });

  test("uma falha posterior mantém os dados com aviso, e a recuperação retira-o", async ({ page }) => {
    await page.clock.install({ time: SERVICE_HOURS_INSTANT });
    await page.goto("/status");
    await expect(serviceRow(page, "Tempos de espera")).toContainText("99,96%");

    await mockApiFailure(page, "serviceStatus");
    await page.clock.runFor(SERVICE_STATUS_REFRESH_MS);
    await expect(page.getByText(STALE_NOTICE)).toBeVisible();
    await expect(serviceRow(page, "Tempos de espera")).toContainText("99,96%");

    await mockServiceStatus(page, SERVICE_STATUS_RESPONSE);
    await page.clock.runFor(SERVICE_STATUS_REFRESH_MS);
    await expect(page.getByText(STALE_NOTICE)).toHaveCount(0);
  });
});
