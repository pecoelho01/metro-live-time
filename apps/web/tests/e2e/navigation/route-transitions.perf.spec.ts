import { expect, test } from "../fixtures/test";
import { throttleLikeMobileDevice } from "../helpers/perf";

// Limite inicial folgado; as páginas são estáticas e devem abrir bem abaixo disto.
const MAXIMUM_TRANSITION_MS = 1500;
const TRANSITIONS = [
  { label: "Linhas", heading: "Linhas" },
  { label: "Viagem", heading: "Pesquisa a tua viagem" },
  { label: "Mapa", heading: "Mapa em tempo real" },
  { label: "Início", heading: "Próximos metros" },
];

test.use({ hasFixedClock: false });

test.describe("transições entre páginas (fluidez)", () => {
  test("cada secção abre rapidamente a partir do menu", async ({ page }, testInfo) => {
    await throttleLikeMobileDevice(page, testInfo);
    await page.goto("/lisboa");
    await expect(page.getByRole("heading", { name: "Próximos metros" })).toBeVisible();
    const transitionDurations: Record<string, number> = {};

    for (const transition of TRANSITIONS) {
      const startedAt = Date.now();
      await page.getByRole("navigation", { name: "Menu principal" })
        .getByRole("link", { name: transition.label, exact: true }).click();
      await expect(page.getByRole("heading", { name: transition.heading, exact: true })).toBeVisible();
      transitionDurations[transition.label] = Date.now() - startedAt;
    }
    await testInfo.attach("route-transitions", {
      body: JSON.stringify(transitionDurations, null, 2),
      contentType: "application/json",
    });

    for (const [label, durationMs] of Object.entries(transitionDurations)) {
      expect(durationMs, `transição para ${label}`).toBeLessThan(MAXIMUM_TRANSITION_MS);
    }
  });
});
