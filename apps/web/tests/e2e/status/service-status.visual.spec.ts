import type { Page } from "@playwright/test";
import { EMPTY_SERVICE_STATUS_RESPONSE, mockApiFailure, mockServiceStatus } from "../fixtures/api-mocks";
import { expect, test } from "../fixtures/test";
import { expectNoHorizontalScroll, expectTargetsOfMinimumSize } from "../helpers/layout";
import { SCREENSHOT_TAG, waitForStableRender } from "../helpers/visual";

const HISTORY_DAYS = 90;
const SERVICE_COUNT = 3;

async function openWithData(page: Page) {
  await page.goto("/status");
  await expect(page.locator(".service-status__bars > span")).toHaveCount(SERVICE_COUNT * HISTORY_DAYS);
  await waitForStableRender(page);
}

async function openWithError(page: Page) {
  await mockApiFailure(page, "serviceStatus");
  await page.goto("/status");
  await expect(page.getByText("Não foi possível consultar o estado das fontes de dados.")).toBeVisible();
  await waitForStableRender(page);
}

async function openWithEmptyHistory(page: Page) {
  await mockServiceStatus(page, EMPTY_SERVICE_STATUS_RESPONSE);
  await page.goto("/status");
  await expect(page.getByRole("heading", { name: "Sem dados de uma ou mais fontes" })).toBeVisible();
  await waitForStableRender(page);
}

const SCENARIOS = [
  { name: "com dados", open: openWithData },
  { name: "com erro", open: openWithError },
  { name: "sem histórico", open: openWithEmptyHistory },
];

test.describe("estado das fontes de dados (aspeto)", () => {
  test("página", { tag: SCREENSHOT_TAG }, async ({ page }) => {
    await openWithData(page);

    await expect(page).toHaveScreenshot("service-status.png", { fullPage: true });
  });

  for (const { name, open } of SCENARIOS) {
    test(`${name}, cabe no ecrã sem scroll horizontal`, async ({ page }) => {
      await open(page);

      await expectNoHorizontalScroll(page);
    });
  }

  test("as 90 barras de cada fonte ficam visíveis e dentro do contentor", async ({ page }) => {
    await openWithData(page);
    const charts = page.locator(".service-status__bars");
    await expect(charts).toHaveCount(SERVICE_COUNT);

    for (const chart of await charts.all()) {
      const measures = await chart.evaluate((element) => {
        const container = element.getBoundingClientRect();
        const bars = Array.from(element.children, (bar) => bar.getBoundingClientRect());
        return {
          barCount: bars.length,
          hiddenBars: bars.filter((bar) => bar.width <= 0 || bar.height <= 0).length,
          outsideBars: bars.filter((bar) => bar.left < container.left - 0.5 || bar.right > container.right + 0.5).length,
        };
      });
      expect(measures).toEqual({ barCount: HISTORY_DAYS, hiddenBars: 0, outsideBars: 0 });
    }
  });

  test("os links e o botão têm o tamanho mínimo", async ({ page, hasTouch }) => {
    await openWithData(page);

    await expectTargetsOfMinimumSize(page.locator("main"), hasTouch);
  });
});
