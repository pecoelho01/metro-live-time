import type { Response } from "@playwright/test";
import { expect, test } from "../fixtures/test";
import { holdRouteResponses, isRscRequestFor, menuLink, ROUTE_TREE_PREFETCH, SLOW_START_TARGETS } from "../helpers/navigation";

function isRouteTreeResponseFor(response: Response, path: string) {
  const isRouteTree = response.request().headers()["next-router-segment-prefetch"] === ROUTE_TREE_PREFETCH;
  return isRouteTree && isRscRequestFor(response.url(), path);
}

// Depende de cabeçalhos internos do router do Next, por isso corre só num projeto.
test.describe("ecrã de espera da navegação", () => {
  for (const target of SLOW_START_TARGETS) {
    test(`mostra logo o ecrã de espera quando ${target.label} ainda não chegou`, async ({ page }) => {
      const path = `/lisboa/${target.segment}`;
      // Desde o Next 16.5, um toque durante o prefetch da página espera por esse prefetch em vez de mostrar o
      // loading.tsx. Por isso o prefetch da página falha e é o pedido da própria navegação que fica retido.
      const releaseResponses = await holdRouteResponses(page, path, { letRouteTreeThrough: true, abortPagePrefetch: true });
      const routeTreeLoaded = page.waitForResponse((response) => isRouteTreeResponseFor(response, path));
      const pagePrefetchFailed = page.waitForEvent("requestfailed", (request) => isRscRequestFor(request.url(), path));
      await page.goto("/lisboa");
      await Promise.all([routeTreeLoaded, pagePrefetchFailed]);

      await menuLink(page, target.label).click();

      await expect(page).toHaveURL(new RegExp(`${path}$`));
      await expect(page.getByRole("status").filter({ hasText: "O metro está a chegar" })).toBeVisible();

      releaseResponses();
      await expect(page.getByRole("heading", { name: target.heading, exact: true })).toBeVisible();
    });
  }
});
