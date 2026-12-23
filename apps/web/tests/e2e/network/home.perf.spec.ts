import { expect, test } from "../fixtures/test";
import { measureFrameRate, observeLoadMetrics, openPageWhenIdle, readLoadMetrics, throttleLikeMobileDevice } from "../helpers/perf";

// Limites iniciais folgados para não falharem por ruído do CI; apertar depois de ver valores estáveis.
// Medido em macOS headless: cerca de 50 fps no scroll em desktop e 60 fps em perf-mobile.
const MAXIMUM_LCP_MS = 2500;
const MAXIMUM_CLS = 0.1;
const MAXIMUM_LONG_TASK_MS = 200;
const MINIMUM_SCROLL_FPS = 40;
const MAXIMUM_DROPPED_FRAMES = 8;
const SCROLL_STEPS = 20;
const SCROLL_STEP_PX = 120;

test.use({ hasFixedClock: false });

test.describe("início da rede (fluidez)", () => {
  test.beforeEach(async ({ page }, testInfo) => {
    await throttleLikeMobileDevice(page, testInfo);
    await observeLoadMetrics(page);
  });

  test("carrega a estação sem saltos nem bloqueios", async ({ page }, testInfo) => {
    await openPageWhenIdle(page, "/lisboa/estacoes/marques-de-pombal");
    await expect(page.locator("article.direction").first()).toBeVisible();

    const loadMetrics = await readLoadMetrics(page);
    await testInfo.attach("load-metrics", { body: JSON.stringify(loadMetrics, null, 2), contentType: "application/json" });

    expect(loadMetrics.largestContentfulPaintMs).toBeLessThan(MAXIMUM_LCP_MS);
    expect(loadMetrics.cumulativeLayoutShift).toBeLessThan(MAXIMUM_CLS);
    expect(loadMetrics.longestTaskMs).toBeLessThan(MAXIMUM_LONG_TASK_MS);
  });

  test("a pesquisa responde sem bloquear a página", async ({ page }) => {
    await openPageWhenIdle(page, "/lisboa");
    const searchInput = page.getByLabel("Estação", { exact: true });
    await expect(searchInput).toBeEditable();

    const frameRate = await measureFrameRate(page, async () => {
      await searchInput.pressSequentially("marques", { delay: 50 });
      await expect(page.locator("#station-suggestions")).toBeVisible();
    });

    expect(frameRate.droppedFrames).toBeLessThanOrEqual(MAXIMUM_DROPPED_FRAMES);
    expect((await readLoadMetrics(page)).longestTaskMs).toBeLessThan(MAXIMUM_LONG_TASK_MS);
  });

  test("o scroll da estação é fluido", async ({ page }, testInfo) => {
    await openPageWhenIdle(page, "/lisboa/estacoes/marques-de-pombal");
    await expect(page.locator("article.direction").first()).toBeVisible();

    const frameRate = await measureFrameRate(page, async () => {
      for (let step = 0; step < SCROLL_STEPS; step += 1) {
        await page.mouse.wheel(0, SCROLL_STEP_PX);
        await page.waitForTimeout(16);
      }
    });
    await testInfo.attach("scroll-frame-rate", { body: JSON.stringify(frameRate, null, 2), contentType: "application/json" });

    expect(frameRate.averageFps).toBeGreaterThanOrEqual(MINIMUM_SCROLL_FPS);
    expect(frameRate.droppedFrames).toBeLessThanOrEqual(MAXIMUM_DROPPED_FRAMES);
  });
});
