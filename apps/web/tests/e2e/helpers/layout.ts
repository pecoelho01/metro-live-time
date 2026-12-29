import { expect, type Locator, type Page } from "@playwright/test";

/** Alvo de toque em ecrãs táteis (ver .agents/policies/responsive-ui.md). */
const MINIMUM_TOUCH_TARGET_PX = 44;
/** Alvo de ponteiro em desktop (WCAG 2.2, critério 2.5.8). */
const MINIMUM_POINTER_TARGET_PX = 24;
const INTERACTIVE_ELEMENTS = "a[href], button:not([disabled]), input:not([type=hidden]), select, textarea";

export async function expectNoHorizontalScroll(page: Page) {
  const overflowWidth = await page.evaluate(() => {
    const root = document.documentElement;
    return root.scrollWidth - root.clientWidth;
  });

  expect(overflowWidth, "a página não deve ter scroll horizontal").toBeLessThanOrEqual(0);
}

/** Usa 44 px em ecrãs táteis e 24 px em desktop. */
export async function expectTargetsOfMinimumSize(scope: Locator, isTouchScreen: boolean) {
  const minimumSizePx = isTouchScreen ? MINIMUM_TOUCH_TARGET_PX : MINIMUM_POINTER_TARGET_PX;
  const smallTargets = await scope.locator(INTERACTIVE_ELEMENTS).evaluateAll((elements, minimumSize) => {
    return elements.flatMap((element) => {
      const bounds = element.getBoundingClientRect();
      const isVisible = bounds.width > 0 && bounds.height > 0;
      if (!isVisible || (bounds.width >= minimumSize && bounds.height >= minimumSize)) return [];

      const label = element.getAttribute("aria-label") || element.textContent?.trim() || element.tagName;
      return [`${label} (${Math.round(bounds.width)}×${Math.round(bounds.height)})`];
    });
  }, minimumSizePx);

  expect(smallTargets, `alvos abaixo de ${minimumSizePx} px`).toEqual([]);
}

/**
 * Confirma que o alvo responde nos cantos de um quadrado de 44 px à volta do seu centro, incluindo a área dada por
 * um `::after`, que `expectTargetsOfMinimumSize` não vê por medir só a caixa do elemento.
 */
export async function expectTouchHitArea(target: Locator) {
  const missedPoints = await target.evaluate((element, minimumSize) => {
    element.scrollIntoView({ block: "center" });
    const bounds = element.getBoundingClientRect();
    // Um píxel para dentro: o WebKit arredonda o ponto e, no limite, pode apanhar o alvo do lado.
    const reach = minimumSize / 2 - 1;
    const offsets = [[-reach, -reach], [reach, -reach], [-reach, reach], [reach, reach]];
    return offsets.filter(([horizontal, vertical]) => {
      const hit = document.elementFromPoint(
        bounds.left + bounds.width / 2 + horizontal,
        bounds.top + bounds.height / 2 + vertical,
      );
      return !element.contains(hit);
    });
  }, MINIMUM_TOUCH_TARGET_PX);

  expect(missedPoints, `cantos sem resposta num alvo de ${MINIMUM_TOUCH_TARGET_PX} px`).toEqual([]);
}

export async function expectNoOverlap(firstElement: Locator, secondElement: Locator) {
  const firstBox = await firstElement.boundingBox();
  const secondBox = await secondElement.boundingBox();
  if (!firstBox || !secondBox) throw new Error("Os dois elementos têm de estar visíveis para comparar as posições.");

  const isOverlapping = firstBox.x < secondBox.x + secondBox.width
    && secondBox.x < firstBox.x + firstBox.width
    && firstBox.y < secondBox.y + secondBox.height
    && secondBox.y < firstBox.y + firstBox.height;
  expect(isOverlapping).toBe(false);
}
