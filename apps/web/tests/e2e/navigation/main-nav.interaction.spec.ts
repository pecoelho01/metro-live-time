import type { Locator } from "@playwright/test";
import { expect, test } from "../fixtures/test";
import { holdRouteResponses, mainMenu, menuLink, SLOW_START_TARGETS } from "../helpers/navigation";

const NAVIGATION_TARGETS = [
  { label: "Viagem", path: "/lisboa/viagem", heading: "Pesquisa a tua viagem" },
  { label: "Linhas", path: "/lisboa/linhas", heading: "Linhas" },
  { label: "Mapa", path: "/lisboa/mapa", heading: "Mapa em tempo real" },
  { label: "Sobre", path: "/lisboa/sobre", heading: "Criador do site" },
  { label: "Início", path: "/lisboa", heading: "Próximos metros" },
];

const PREFETCHED_SEGMENTS = ["viagem", "linhas", "mapa", "sobre"];

function backgroundOf(link: Locator) {
  return link.evaluate((element) => getComputedStyle(element).backgroundColor);
}

test.describe("navegação principal", () => {
  test("percorre todas as secções e marca a página atual", { tag: "@todos-dispositivos" }, async ({ page }) => {
    await page.goto("/lisboa");

    for (const target of NAVIGATION_TARGETS) {
      await mainMenu(page).getByRole("link", { name: target.label, exact: true }).click();

      await expect(page).toHaveURL(new RegExp(`${target.path}$`));
      await expect(page.getByRole("heading", { name: target.heading, exact: true })).toBeVisible();
      await expect(mainMenu(page).getByRole("link", { name: target.label, exact: true }))
        .toHaveAttribute("aria-current", "page");
    }
  });

  for (const target of SLOW_START_TARGETS) {
    test(`destaca ${target.label} logo no toque, antes de o servidor responder`, { tag: "@todos-dispositivos" }, async ({ page }) => {
      const releaseResponses = await holdRouteResponses(page, `/lisboa/${target.segment}`, { letRouteTreeThrough: false });
      await page.goto("/lisboa");
      const activeBackground = await backgroundOf(menuLink(page, "Início"));
      const inactiveBackground = await backgroundOf(menuLink(page, "Sobre"));

      await menuLink(page, target.label).click();

      // O pathname ainda não mudou, mas só o item tocado tem o aspeto de ativo.
      await expect(page).toHaveURL(/\/lisboa$/);
      await expect(menuLink(page, target.label)).toHaveCSS("background-color", activeBackground);
      await expect(menuLink(page, "Início")).toHaveCSS("background-color", inactiveBackground);
      await expect(menuLink(page, "Início")).toHaveAttribute("aria-current", "page");

      releaseResponses();
      await expect(page.getByRole("heading", { name: target.heading, exact: true })).toBeVisible();
      await expect(menuLink(page, target.label)).toHaveAttribute("aria-current", "page");
    });
  }

  for (const network of ["lisboa", "porto"]) {
    test(`faz prefetch de todas as secções ao abrir a página (${network})`, async ({ page }) => {
      const prefetchedPaths = new Set<string>();
      page.on("request", (request) => {
        if (request.headers()["next-router-prefetch"]) prefetchedPaths.add(new URL(request.url()).pathname);
      });

      await page.goto(`/${network}`);

      for (const segment of PREFETCHED_SEGMENTS) {
        await expect.poll(() => prefetchedPaths.has(`/${network}/${segment}`), `prefetch de /${segment}`).toBe(true);
      }
    });
  }

  test("o Início fica marcado na página de uma estação", async ({ page }) => {
    await page.goto("/lisboa/estacoes/marques-de-pombal");

    await expect(mainMenu(page).getByRole("link", { name: "Início", exact: true }))
      .toHaveAttribute("aria-current", "page");
  });

  test("o viewport cobre o ecrã para a barra respeitar as safe areas do iOS", async ({ page }) => {
    // Sem viewport-fit=cover, o iOS devolve 0 em env(safe-area-inset-*) e a barra fica sob o indicador home.
    await page.goto("/lisboa");

    await expect(page.locator('meta[name="viewport"]')).toHaveAttribute("content", /viewport-fit=cover/);
  });

  test("muda de rede através da ligação do cabeçalho", { tag: "@todos-dispositivos" }, async ({ page }) => {
    await page.goto("/lisboa/linhas");

    await page.getByRole("link", { name: "Mudar de metro (atual: Lisboa)" }).filter({ visible: true }).click();

    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("heading", { name: "Qual rede?" })).toBeVisible();
  });

  test("alterna o tema e mantém-no depois de recarregar", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/lisboa");

    await page.getByRole("button", { name: "Ativar modo escuro" }).filter({ visible: true }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(page.getByRole("button", { name: "Ativar modo claro" }).filter({ visible: true })).toBeVisible();
  });
});
