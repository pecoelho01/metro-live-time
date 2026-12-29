import { expect, test } from "../fixtures/test";
import { distance, elementCenter, stationButton, waitForMap3D, zoomIn3D } from "../helpers/map";
import { measureFrameRate, openPageWhenIdle, throttleLikeMobileDevice } from "../helpers/perf";

// No runner do GitHub (renderização por software em 1280 px) o arrastar mediu 33–35 fps; localmente ~60 fps.
// O limite serve para apanhar regressões graves, não para medir o desempenho num dispositivo real.
const MINIMUM_PAN_FPS = 25;
const MAXIMUM_DROPPED_FRAMES = 15;
const PAN_STEPS = 20;
const PAN_STEP_PX = 15;
const ZOOM_ANIMATION_MS = 400;

test.use({ hasFixedClock: false });

test.describe("mapa da rede (fluidez)", () => {
  test.beforeEach(async ({ page }, testInfo) => {
    await throttleLikeMobileDevice(page, testInfo);
  });

  test("arrastar o mapa é fluido", async ({ page }, testInfo) => {
    await openPageWhenIdle(page, "/lisboa/mapa");
    await waitForMap3D(page);
    await zoomIn3D(page);
    const mapBounds = await page.locator(".network-map__canvas").boundingBox();
    if (!mapBounds) throw new Error("O mapa não está visível.");

    const centerX = mapBounds.x + mapBounds.width / 2;
    const centerY = mapBounds.y + mapBounds.height / 2;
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

  test("o zoom responde sem engasgos", async ({ page }, testInfo) => {
    await openPageWhenIdle(page, "/lisboa/mapa");
    await waitForMap3D(page);
    async function stationDistance() {
      return distance(await elementCenter(stationButton(page, "Marquês de Pombal")), await elementCenter(stationButton(page, "Saldanha")));
    }
    const initialDistance = await stationDistance();

    const frameRate = await measureFrameRate(page, async () => {
      for (let step = 0; step < 2; step += 1) {
        await zoomIn3D(page);
        // A medição tem de incluir a animação toda.
        await page.waitForTimeout(ZOOM_ANIMATION_MS);
      }
    });
    await testInfo.attach("zoom-frame-rate", { body: JSON.stringify(frameRate, null, 2), contentType: "application/json" });

    expect(await stationDistance()).toBeGreaterThan(initialDistance * 1.5);
    expect(frameRate.droppedFrames).toBeLessThanOrEqual(MAXIMUM_DROPPED_FRAMES);
  });
});
