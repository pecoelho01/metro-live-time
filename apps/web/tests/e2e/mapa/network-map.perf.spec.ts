import { expect, test } from "../fixtures/test";
import { measureFrameRate, openPageWhenIdle, throttleLikeMobileDevice } from "../helpers/perf";

// No runner do GitHub (renderização por software em 1280 px) o arrastar mediu 33–35 fps; localmente ~60 fps.
// O limite serve para apanhar regressões graves, não para medir o desempenho num dispositivo real.
const MINIMUM_PAN_FPS = 25;
const MAXIMUM_DROPPED_FRAMES = 15;
const PAN_STEPS = 20;
const PAN_STEP_PX = 15;

test.use({ hasFixedClock: false });

test.describe("mapa da rede (fluidez)", () => {
  test.beforeEach(async ({ page }, testInfo) => {
    await throttleLikeMobileDevice(page, testInfo);
  });

  test("arrastar o mapa é fluido", async ({ page }, testInfo) => {
    await openPageWhenIdle(page, "/lisboa/mapa");
    const mapScroller = page.locator(".network-map__scroller");
    await expect(page.locator(".network-map__svg")).toBeVisible();
    await page.getByRole("button", { name: "Aumentar zoom" }).click();
    const scrollerBounds = await mapScroller.boundingBox();
    if (!scrollerBounds) throw new Error("O mapa não está visível.");

    const centerX = scrollerBounds.x + scrollerBounds.width / 2;
    const centerY = scrollerBounds.y + scrollerBounds.height / 2;
    const frameRate = await measureFrameRate(page, async () => {
      await page.mouse.move(centerX, centerY);
      await page.mouse.down();
      for (let step = 1; step <= PAN_STEPS; step += 1) {
        await page.mouse.move(centerX - step * PAN_STEP_PX, centerY - step * PAN_STEP_PX);
        await page.waitForTimeout(16);
      }
      await page.mouse.up();
    });
    await testInfo.attach("pan-frame-rate", { body: JSON.stringify(frameRate, null, 2), contentType: "application/json" });

    expect(frameRate.averageFps).toBeGreaterThanOrEqual(MINIMUM_PAN_FPS);
    expect(frameRate.droppedFrames).toBeLessThanOrEqual(MAXIMUM_DROPPED_FRAMES);
  });

  test("o zoom responde sem engasgos", async ({ page }) => {
    await openPageWhenIdle(page, "/lisboa/mapa");
    await expect(page.locator(".network-map__svg")).toBeVisible();

    const frameRate = await measureFrameRate(page, async () => {
      await page.getByRole("button", { name: "Aumentar zoom" }).click();
      await page.getByRole("button", { name: "Aumentar zoom" }).click();
      await page.getByRole("button", { name: "Diminuir zoom" }).click();
    });

    expect(frameRate.droppedFrames).toBeLessThanOrEqual(MAXIMUM_DROPPED_FRAMES);
  });
});
