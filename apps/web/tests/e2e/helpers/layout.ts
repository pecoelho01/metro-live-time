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
