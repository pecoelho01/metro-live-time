import type { Locator } from "@playwright/test";

/** Classes dos antepassados que cortam o contorno de foco, incluindo o `outline-offset`. Vazio se se vê inteiro. */
export function ancestorsClippingFocusRing(locator: Locator) {
  return locator.evaluate((element) => {
    const { outlineOffset, outlineWidth } = getComputedStyle(element);
    const ringOverflow = Number.parseFloat(outlineOffset) + Number.parseFloat(outlineWidth);
    const box = element.getBoundingClientRect();
    const clippingAncestors: string[] = [];

    for (let ancestor = element.parentElement; ancestor && ancestor !== document.body; ancestor = ancestor.parentElement) {
      if (getComputedStyle(ancestor).overflowX === "visible") continue;

      const ancestorBox = ancestor.getBoundingClientRect();
      const isClipped = box.left - ringOverflow < ancestorBox.left
        || box.right + ringOverflow > ancestorBox.right
        || box.top - ringOverflow < ancestorBox.top
        || box.bottom + ringOverflow > ancestorBox.bottom;
      if (isClipped) clippingAncestors.push(ancestor.className);
    }

    return clippingAncestors;
  });
}
