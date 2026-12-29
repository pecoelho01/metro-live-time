import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/test";
import { openPageWhenIdle, throttleLikeMobileDevice } from "../helpers/perf";

// Limite inicial folgado; as páginas são estáticas e devem abrir bem abaixo disto.
const MAXIMUM_TRANSITION_MS = 1500;
// O toque tem de dar feedback antes da resposta do servidor (#110): com 4G, só a latência passa dos 150 ms.
const MAXIMUM_FEEDBACK_MS = 150;
const TRANSITIONS = [
  { label: "Linhas", heading: "Linhas" },
  { label: "Viagem", heading: "Planeia a viagem com a tua IA" },
  { label: "Mapa", heading: "Mapa em tempo real" },
  { label: "Início", heading: "Próximos metros" },
];

test.use({ hasFixedClock: false });

function menuLink(page: Page, label: string) {
  return page.getByRole("navigation", { name: "Menu principal" }).getByRole("link", { name: label, exact: true });
}

/**
 * Mede o tempo entre o clique e o primeiro frame em que o item aparece destacado (classe active),
 * seja por estar pendente ou por já ser a página atual. O observador é instalado antes do clique, num passo
 * separado, para não perder a mudança.
 */
async function measureFeedbackMs(page: Page, label: string) {
  await menuLink(page, label).evaluate((link) => {
    const feedback = new Promise<number>((resolve) => {
      let clickedAt = 0;
      const showsFeedback = () => link.classList.contains("active");
      const observer = new MutationObserver(() => {
        if (!clickedAt || !showsFeedback()) return;
        observer.disconnect();
        requestAnimationFrame(() => resolve(performance.now() - clickedAt));
      });
      link.addEventListener("click", () => { clickedAt = performance.now(); }, { capture: true, once: true });
      observer.observe(link, { attributes: true, attributeFilter: ["class"] });
    });
    Object.assign(window, { e2eNavigationFeedback: feedback });
  });

  await menuLink(page, label).click();
  return page.evaluate(() => (window as unknown as { e2eNavigationFeedback: Promise<number> }).e2eNavigationFeedback);
}

test.describe("transições entre páginas (fluidez)", () => {
  test("cada secção abre rapidamente a partir do menu", async ({ page }, testInfo) => {
    await throttleLikeMobileDevice(page, testInfo);
    await openPageWhenIdle(page, "/lisboa");
    await expect(page.getByRole("heading", { name: "Próximos metros" })).toBeVisible();
    const transitionDurations: Record<string, number> = {};

    for (const transition of TRANSITIONS) {
      const startedAt = Date.now();
      await menuLink(page, transition.label).click();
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

  test("o item tocado dá feedback antes de o servidor responder", async ({ page }, testInfo) => {
    await throttleLikeMobileDevice(page, testInfo);
    await openPageWhenIdle(page, "/lisboa");
    await expect(page.getByRole("heading", { name: "Próximos metros" })).toBeVisible();
    const feedbackDurations: Record<string, number> = {};

    for (const transition of TRANSITIONS) {
      feedbackDurations[transition.label] = Math.round(await measureFeedbackMs(page, transition.label));
      await expect(page.getByRole("heading", { name: transition.heading, exact: true })).toBeVisible();
    }
    await testInfo.attach("navigation-feedback", {
      body: JSON.stringify(feedbackDurations, null, 2),
      contentType: "application/json",
    });

    for (const [label, durationMs] of Object.entries(feedbackDurations)) {
      expect(durationMs, `feedback do toque em ${label}`).toBeLessThan(MAXIMUM_FEEDBACK_MS);
    }
  });
});
