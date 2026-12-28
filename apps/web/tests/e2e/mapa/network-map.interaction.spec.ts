import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/test";
import { expectGlass, expectNoNestedGlass, expectOpaqueSurface } from "../helpers/glass";
import {
  clickYellowTrain,
  emulateMouseWheelDelta,
  emulateTrackpadWheelDelta,
  mapScrollPosition,
  mapTrains,
  openTrainDetailsWithKeyboard,
  recordWheelPrevention,
  stationDetails,
  stationHitArea,
  trainDetails,
} from "../helpers/map";

// Limite de segurança para descer o zoom até ao mínimo, que depende do tamanho do ecrã.
const MAXIMUM_ZOOM_OUT_CLICKS = 10;
// O browser arredonda a posição do scroll, por isso o ponto debaixo do cursor pode mudar até cerca de um píxel.
const MAXIMUM_ZOOM_ANCHOR_DRIFT_PX = 2;

test.describe("mapa da rede", () => {
  test("filtra os comboios por linha", async ({ page }) => {
    await page.goto("/lisboa/mapa");
    const filters = page.locator(".network-map__filters");
    await expect(mapTrains(page)).toHaveCount(12);

    await filters.getByRole("button", { name: "Azul" }).click();

    await expect(filters.getByRole("button", { name: "Azul" })).toHaveAttribute("aria-pressed", "true");
    await expect(filters.getByRole("button", { name: "Todos" })).toHaveAttribute("aria-pressed", "false");
    await expect(mapTrains(page)).toHaveCount(6);
  });

  test("os controlos e os detalhes são de vidro, sem vidro sobre vidro", async ({ page }) => {
    await page.goto("/lisboa/mapa");
    await expectGlass(page.locator(".network-map__filters"));
    await expectGlass(page.locator(".network-map__zoom"));

    await clickYellowTrain(page);
    await expectGlass(trainDetails(page));
    await expectOpaqueSurface(page.locator(".results.visible"));
    await expectNoNestedGlass(page);
  });

  test("em ecrãs baixos, o zoom fica opaco enquanto os detalhes o cobrem", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto("/lisboa/mapa");
    await clickYellowTrain(page);

    await expectGlass(trainDetails(page));
    await expectOpaqueSurface(page.locator(".network-map__zoom"));
  });

  test("aumenta o zoom, volta a enquadrar a rede e respeita o zoom mínimo", async ({ page }) => {
    await page.goto("/lisboa/mapa");
    const mapDiagram = page.locator(".network-map__svg");
    await expect(mapDiagram).toBeVisible();
    const initialWidth = (await mapDiagram.boundingBox())?.width ?? 0;

    await page.getByRole("button", { name: "Aumentar zoom" }).click();
    await expect.poll(async () => (await mapDiagram.boundingBox())?.width ?? 0).toBeGreaterThan(initialWidth);

    await page.getByRole("button", { name: "Centrar a rede" }).click();
    await expect.poll(async () => Math.round((await mapDiagram.boundingBox())?.width ?? 0))
      .toBe(Math.round(initialWidth));

    const zoomOutButton = page.getByRole("button", { name: "Diminuir zoom" });
    for (let click = 0; click < MAXIMUM_ZOOM_OUT_CLICKS && await zoomOutButton.isEnabled(); click += 1) {
      await zoomOutButton.click();
    }
    await expect(zoomOutButton).toBeDisabled();
  });

  test("mostra e fecha os detalhes de um comboio", { tag: "@todos-dispositivos" }, async ({ page }) => {
    await page.goto("/lisboa/mapa");

    await clickYellowTrain(page);
    await expect(trainDetails(page)).toContainText("Amarela");
    await expect(trainDetails(page)).toContainText("Odivelas");

    await page.getByRole("button", { name: "Fechar detalhes" }).click();
    await expect(trainDetails(page)).toBeHidden();
    await expect(page.getByRole("button", { name: "Amarela, sentido Odivelas" }).last()).toBeFocused();
  });

  test("abre os detalhes de um comboio com o teclado", async ({ page }) => {
    await page.goto("/lisboa/mapa");

    await openTrainDetailsWithKeyboard(page);

    await expect(trainDetails(page)).toContainText("Odivelas");
  });

  test("tocar numa estação abre a folha da estação e daí os tempos de espera", { tag: "@todos-dispositivos" }, async ({ page }) => {
    await page.goto("/lisboa/mapa");

    await stationHitArea(page, "Alameda").click();
    const alamedaDetails = stationDetails(page, "Alameda");
    await expect(alamedaDetails.getByRole("list", { name: "Linhas" })).toContainText("Verde");
    await expect(alamedaDetails.getByRole("list", { name: "Linhas" })).toContainText("Vermelha");

    await alamedaDetails.getByRole("link", { name: "Ver tempos de espera" }).click();
    await expect(page).toHaveURL(/\/lisboa\/estacoes\/alameda$/);
  });

  test("abre a folha de uma estação com o teclado e mostra só uma folha de cada vez", { tag: "@todos-dispositivos" }, async ({ page }) => {
    await page.goto("/lisboa/mapa");
    await openTrainDetailsWithKeyboard(page);
    await expect(trainDetails(page)).toBeVisible();

    await page.getByRole("button", { name: "Estação Alameda" }).focus();
    await page.keyboard.press("Enter");

    await expect(stationDetails(page, "Alameda")).toBeVisible();
    await expect(trainDetails(page)).toBeHidden();
  });
});

test.describe("roda do rato e trackpad no mapa", () => {
  test.skip(({ isMobile }) => isMobile, "Os dispositivos móveis emulados não têm roda do rato.");

  test("um gesto no trackpad desloca o mapa uma só vez, sem mover a página", async ({ page }) => {
    await emulateTrackpadWheelDelta(page);
    await openZoomedMap(page);
    await moveMouseOverMap(page);
    const wheelPrevention = await recordWheelPrevention(page);
    const initialPosition = await mapScrollPosition(page);

    await page.mouse.wheel(30, 25);

    await expect.poll(wheelPrevention).toEqual([true]);
    const finalPosition = await mapScrollPosition(page);
    expect(finalPosition.left - initialPosition.left).toBeCloseTo(30, 0);
    expect(finalPosition.top - initialPosition.top).toBeCloseTo(25, 0);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });

  test("um deslize vertical rápido no trackpad desloca o mapa sem mudar o zoom", async ({ page }) => {
    await emulateTrackpadWheelDelta(page);
    await openZoomedMap(page);
    await moveMouseOverMap(page);
    const wheelPrevention = await recordWheelPrevention(page);
    const initialWidth = (await mapBounds(page)).width;
    const initialPosition = await mapScrollPosition(page);

    await page.mouse.wheel(0, 85);
    await page.mouse.wheel(0, -40);

    await expect.poll(wheelPrevention).toEqual([true, true]);
    const finalPosition = await mapScrollPosition(page);
    expect(finalPosition.top - initialPosition.top).toBeCloseTo(45, 0);
    expect((await mapBounds(page)).width).toBe(initialWidth);
  });

  test("Shift + roda desloca o mapa na horizontal", async ({ page }) => {
    await emulateMouseWheelDelta(page);
    await openZoomedMap(page);
    await moveMouseOverMap(page);
    const wheelPrevention = await recordWheelPrevention(page);
    const initialWidth = (await mapBounds(page)).width;
    const initialPosition = await mapScrollPosition(page);

    await page.keyboard.down("Shift");
    await page.mouse.wheel(0, 100);
    await page.keyboard.up("Shift");

    await expect.poll(wheelPrevention).toEqual([true]);
    const finalPosition = await mapScrollPosition(page);
    expect(finalPosition.left - initialPosition.left).toBeCloseTo(100, 0);
    expect(finalPosition.top).toBe(initialPosition.top);
    expect((await mapBounds(page)).width).toBe(initialWidth);
  });

  test("o zoom com a roda mantém o ponto debaixo do cursor", async ({ page }) => {
    await emulateMouseWheelDelta(page);
    await openZoomedMap(page);
    const cursor = await moveMouseOverMap(page);
    const wheelPrevention = await recordWheelPrevention(page);
    const initialMap = await mapBounds(page);

    await page.mouse.wheel(0, -100);

    await expect.poll(wheelPrevention).toEqual([true]);
    await expect.poll(async () => (await mapBounds(page)).width).toBeGreaterThan(initialMap.width);
    const finalMap = await mapBounds(page);
    const scaleChange = finalMap.width / initialMap.width;
    const anchorX = finalMap.x + (cursor.x - initialMap.x) * scaleChange;
    const anchorY = finalMap.y + (cursor.y - initialMap.y) * scaleChange;
    expect(Math.abs(anchorX - cursor.x)).toBeLessThan(MAXIMUM_ZOOM_ANCHOR_DRIFT_PX);
    expect(Math.abs(anchorY - cursor.y)).toBeLessThan(MAXIMUM_ZOOM_ANCHOR_DRIFT_PX);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });
});

/** Com o mapa ampliado e centrado, há espaço para o deslocar em todas as direções. */
async function openZoomedMap(page: Page) {
  await page.goto("/lisboa/mapa");
  const initialMap = await mapBounds(page);
  await page.getByRole("button", { name: "Aumentar zoom" }).click();
  await expect.poll(async () => (await mapBounds(page)).width).toBeGreaterThan(initialMap.width);
}

/** Põe o rato fora do centro do mapa, onde um zoom à volta do centro desviaria o ponto debaixo do cursor. */
async function moveMouseOverMap(page: Page) {
  const scrollerBounds = await visibleBounds(page, ".network-map__scroller");
  const cursor = {
    x: Math.round(scrollerBounds.x + scrollerBounds.width * 0.4),
    y: Math.round(scrollerBounds.y + scrollerBounds.height * 0.4),
  };
  await page.mouse.move(cursor.x, cursor.y);
  return cursor;
}

function mapBounds(page: Page) {
  return visibleBounds(page, ".network-map__svg");
}

async function visibleBounds(page: Page, selector: string) {
  const bounds = await page.locator(selector).boundingBox();
  if (!bounds) {
    throw new Error(`O elemento ${selector} não está visível.`);
  }
  return bounds;
}
