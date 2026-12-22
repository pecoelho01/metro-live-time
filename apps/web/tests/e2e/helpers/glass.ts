import { expect, type Locator, type Page } from "@playwright/test";

/** Desfoques do próprio elemento e dos seus pseudo-elementos; vazio se não houver nenhum. */
function backdropFiltersOf(locator: Locator) {
  return locator.evaluate((element) => {
    const filters = [null, "::before", "::after"].map((pseudoElement) => {
      const style = getComputedStyle(element, pseudoElement);
      // O Safari antigo só conhece a propriedade com prefixo.
      return style.backdropFilter || style.getPropertyValue("-webkit-backdrop-filter");
    });
    return filters.filter((filter) => filter && filter !== "none");
  });
}

export async function expectGlass(locator: Locator) {
  await expect.poll(() => backdropFiltersOf(locator), "superfície de vidro").not.toEqual([]);
}

/** Sem desfoque e com a cor de fundo sem canal alfa. */
export async function expectOpaqueSurface(locator: Locator) {
  await expect.poll(() => backdropFiltersOf(locator), "superfície sem desfoque").toEqual([]);
  const background = await locator.evaluate((element) => getComputedStyle(element).backgroundColor);
  // `rgb(r, g, b)` ou `color(srgb r g b)`; um fundo translúcido traz um quarto valor.
  expect(background, "fundo opaco").toMatch(/^(rgb\([^,]+,[^,]+,[^,]+\)|color\(srgb [\d.]+ [\d.]+ [\d.]+\))$/);
}

export async function expectNoNestedGlass(page: Page) {
  const nestedElements = await page.evaluate(() => {
    function hasBackdropFilter(element: Element, pseudoElement: string | null) {
      const style = getComputedStyle(element, pseudoElement);
      const filter = style.backdropFilter || style.getPropertyValue("-webkit-backdrop-filter");
      return Boolean(filter) && filter !== "none";
    }

    function hasPseudoGlass(element: Element) {
      return hasBackdropFilter(element, "::before") || hasBackdropFilter(element, "::after");
    }

    const allElements = Array.from(document.querySelectorAll("body *"));
    const glassElements = allElements.filter((element) => hasBackdropFilter(element, null));
    return allElements
      .filter((element) => glassElements.includes(element) || hasPseudoGlass(element))
      .filter((element) => glassElements.some((glassElement) => (
        glassElement.contains(element) && (glassElement !== element || hasPseudoGlass(element))
      )))
      .map((element) => element.className.toString());
  });

  expect(nestedElements, "vidro dentro de vidro").toEqual([]);
}
