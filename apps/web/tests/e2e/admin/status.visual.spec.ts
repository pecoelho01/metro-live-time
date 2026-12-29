import type { Locator, Page } from "@playwright/test";
import { mockAdminApi } from "../fixtures/api-mocks";
import { expect, test } from "../fixtures/test";
import { expectNoHorizontalScroll } from "../helpers/layout";
import { waitForStableRender } from "../helpers/visual";

const ADMIN_STATUS_PATH = "/admin/status";
/** Até esta largura, as colunas de cada serviço reorganizam-se em duas filas. */
const STACKED_SERVICES_MAX_WIDTH_PX = 820;
const TALL_VIEWPORT_HEIGHT_PX = 1400;

async function openDashboard(page: Page) {
  await mockAdminApi(page, { isSessionActive: true });
  await page.goto(ADMIN_STATUS_PATH);
  await expect(page.locator(".admin-service-row")).toHaveCount(3);
  await waitForStableRender(page);
}

async function openLogin(page: Page) {
  await mockAdminApi(page, { isSessionActive: false });
  await page.goto(ADMIN_STATUS_PATH);
  await expect(page.getByLabel("PIN de 4 dígitos")).toBeVisible();
  await waitForStableRender(page);
}

/** Distância do último texto de introdução ao formulário e altura do painel, que não deve depender do ecrã. */
function loginShape(panel: Locator) {
  return panel.evaluate((element) => {
    const paragraph = element.querySelector(".admin-muted");
    const form = element.querySelector(".admin-pin-form");
    if (!paragraph || !form) throw new Error("O login tem de mostrar a introdução e o formulário.");

    return {
      spacing: form.getBoundingClientRect().top - paragraph.getBoundingClientRect().bottom,
      expectedSpacing: parseFloat(getComputedStyle(element).rowGap),
      height: element.getBoundingClientRect().height,
    };
  });
}

test.describe("área reservada (aspeto)", () => {
  test("o login tem só a altura do conteúdo", async ({ page, viewport }) => {
    await openLogin(page);
    const panel = page.locator(".admin-login");
    const shape = await loginShape(panel);

    await page.setViewportSize({ width: viewport?.width ?? 1280, height: TALL_VIEWPORT_HEIGHT_PX });
    const tallShape = await loginShape(panel);

    expect(shape.spacing).toBeCloseTo(shape.expectedSpacing, 0);
    expect(tallShape.spacing).toBeCloseTo(shape.expectedSpacing, 0);
    expect(tallShape.height).toBeCloseTo(shape.height, 0);
  });

  test("o campo e o botão do login são arredondados", async ({ page }) => {
    await openLogin(page);

    await expect(page.getByLabel("PIN de 4 dígitos")).not.toHaveCSS("border-top-left-radius", "0px");
    await expect(page.getByRole("button", { name: "Entrar" })).not.toHaveCSS("border-top-left-radius", "0px");
    await expectNoHorizontalScroll(page);
  });

  test("os botões do painel são arredondados e a página não tem scroll horizontal", async ({ page }) => {
    await openDashboard(page);

    for (const name of ["Terminar sessão", "Atualizar agora"]) {
      await expect(page.getByRole("button", { name })).not.toHaveCSS("border-top-left-radius", "0px");
    }
    await expectNoHorizontalScroll(page);
  });

  test("as colunas dos serviços ficam alinhadas entre linhas", async ({ page, viewport }) => {
    test.skip(!viewport || viewport.width <= STACKED_SERVICES_MAX_WIDTH_PX, "Em ecrãs estreitos não há colunas.");
    await openDashboard(page);

    const rows = await page.locator(".admin-service-row").evaluateAll((elements) => elements.map((element) => {
      function bounds(selector: string) {
        const column = element.querySelector(selector);
        if (!column) throw new Error(`Falta a coluna ${selector}.`);
        return column.getBoundingClientRect();
      }

      return {
        diagnosticLeft: Math.round(bounds(".admin-service-row__diagnostic").left),
        latencyLeft: Math.round(bounds(".admin-service-row__latency").left),
        statusRight: Math.round(bounds(".admin-health-card__status").right),
        // A etiqueta alinha-se à direita: se não couber na coluna, cresce para cima da latência.
        isStatusOverLatency: bounds(".admin-health-card__status").left < bounds(".admin-service-row__latency").right,
      };
    }));

    expect(rows.map((row) => row.isStatusOverLatency)).toEqual([false, false, false]);
    for (const column of ["diagnosticLeft", "latencyLeft", "statusRight"] as const) {
      expect(new Set(rows.map((row) => row[column])).size, column).toBe(1);
    }
  });
});
