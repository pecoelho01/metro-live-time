import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures/test";
import { expectGlass, expectNoNestedGlass, expectOpaqueSurface } from "../helpers/glass";
import {
  expectIndicatorOn,
  holdRouteResponses,
  mainMenu,
  menuIndicator,
  menuLink,
  slideMenu,
  SLOW_START_TARGETS,
  touchSlideMenu,
} from "../helpers/navigation";

const NAVIGATION_TARGETS = [
  { label: "Viagem", path: "/lisboa/viagem", heading: "Planeia a viagem com a tua IA" },
  { label: "Linhas", path: "/lisboa/linhas", heading: "Linhas" },
  { label: "Mapa", path: "/lisboa/mapa", heading: "Mapa em tempo real" },
  { label: "Sobre", path: "/lisboa/sobre", heading: "Criador do site" },
  { label: "Início", path: "/lisboa", heading: "Próximos metros" },
];

const PREFETCHED_SEGMENTS = ["viagem", "linhas", "mapa", "sobre"];

async function expectFilterWidthToMatchMenu(page: Page, refractionFilter: Locator) {
  const menuWidth = await mainMenu(page).evaluate((element) => (element as HTMLElement).offsetWidth);
  await expect(refractionFilter).toHaveAttribute("width", String(menuWidth));
}

function centerX(element: Element) {
  const { left, width } = element.getBoundingClientRect();
  return left + width / 2;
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
      await expectIndicatorOn(page, target.label);
    }
  });

  test("deslizar na barra leva a cápsula e abre a secção onde se larga", { tag: "@todos-dispositivos" }, async ({ page }) => {
    await page.goto("/lisboa");

    await slideMenu(page, "Início", "Mapa");

    await expectIndicatorOn(page, "Mapa");
    await expect(page).toHaveURL(/\/lisboa$/);

    await page.mouse.up();
    await expect(page).toHaveURL(/\/lisboa\/mapa$/);
    await expect(page.getByRole("heading", { name: "Mapa em tempo real", exact: true })).toBeVisible();
    await expectIndicatorOn(page, "Mapa");
  });

  test("deslizar com o dedo abre a secção", { tag: "@todos-dispositivos" }, async ({ page, browserName, hasTouch }) => {
    test.skip(browserName !== "chromium" || !hasTouch, "o toque contínuo só se simula através do CDP, em ecrãs táteis");
    await page.goto("/lisboa");

    await touchSlideMenu(page, "Início", "Linhas");

    await expect(page).toHaveURL(/\/lisboa\/linhas$/);
    await expectIndicatorOn(page, "Linhas");
  });

  test("os ícones da cápsula ficam alinhados com os da barra a meio do caminho", async ({ page }) => {
    await page.goto("/lisboa");
    await slideMenu(page, "Início", "Viagem", { share: 0.5 });
    // O esticar e o seguimento do ponteiro acabam pouco depois de o rato parar.
    await expect(mainMenu(page).locator("[data-dragging]")).toHaveAttribute("style", /--indicator-drag-index: 0\.5000.*--indicator-stretch: 0\.0000/);

    const [indicatorCenter, homeIcon, homeIconCopy] = await Promise.all([
      menuIndicator(page).evaluate(centerX),
      menuLink(page, "Início").locator(".menu-icon").evaluate(centerX),
      menuIndicator(page).locator(".menu-icon").first().evaluate(centerX),
    ]);
    // A cápsula amplia a cópia 1.08 vezes a partir do seu centro.
    expect(homeIconCopy).toBeCloseTo(indicatorCenter + (homeIcon - indicatorCenter) * 1.08, 0);
    await page.mouse.up();
  });

  test("voltar ao ponto de partida cancela e o toque seguinte funciona", async ({ page }) => {
    // Na página de uma estação, um toque em Início sairia da página.
    await page.goto("/lisboa/estacoes/marques-de-pombal");

    await slideMenu(page, "Início", "Linhas");
    const start = await menuLink(page, "Início").boundingBox();
    if (!start) throw new Error("O item Início não está visível na barra.");
    // Para lá do primeiro item, a cápsula fica presa ao limite da barra.
    await page.mouse.move(Math.max(start.x - 20, 0), start.y + start.height / 2, { steps: 5 });
    await expectIndicatorOn(page, "Início");
    await page.mouse.up();

    await expect(mainMenu(page).locator("[data-dragging]")).toHaveCount(0);
    await expect(page).toHaveURL(/\/estacoes\/marques-de-pombal$/);

    await menuLink(page, "Linhas").click();
    await expect(page).toHaveURL(/\/lisboa\/linhas$/);
  });

  test("fora das secções da barra não há cápsula, mas pode-se deslizar", async ({ page }) => {
    await page.goto("/lisboa/definicoes");
    await expect(menuIndicator(page)).toHaveCSS("opacity", "0");

    await slideMenu(page, "Viagem", "Linhas");
    await expectIndicatorOn(page, "Linhas");
    await page.mouse.up();

    await expect(page).toHaveURL(/\/lisboa\/linhas$/);
  });

  for (const target of SLOW_START_TARGETS) {
    test(`destaca ${target.label} logo no toque, antes de o servidor responder`, { tag: "@todos-dispositivos" }, async ({ page }) => {
      const releaseResponses = await holdRouteResponses(page, `/lisboa/${target.segment}`, { letRouteTreeThrough: false });
      await page.goto("/lisboa");

      await menuLink(page, target.label).click();

      // O pathname ainda não mudou, mas só o item tocado tem o aspeto de ativo.
      await expect(page).toHaveURL(/\/lisboa$/);
      await expectIndicatorOn(page, target.label);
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
      // O Next só faz o prefetch quando o IntersectionObserver vê os links, o que exige um frame desenhado. O WebKit
      // sem janela pode ficar vários segundos sem desenhar (#167); a captura obriga-o a desenhar um frame.
      await page.screenshot();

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

    await page.getByRole("link", { name: "Rede atual: Lisboa · Mudar de metro" }).filter({ visible: true }).click();

    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("heading", { name: "Qual rede?" })).toBeVisible();
  });

  test("o cabeçalho e a barra não têm botão de tema", async ({ page }) => {
    await page.goto("/lisboa");

    await expect(mainMenu(page)).toBeAttached();
    await expect(page.getByRole("button", { name: /modo (claro|escuro)/i, includeHidden: true })).toHaveCount(0);
  });

  test("o vidro fica na barra e o conteúdo é opaco", { tag: "@todos-dispositivos" }, async ({ page }) => {
    await page.goto("/lisboa/linhas");

    await expectGlass(mainMenu(page));
    await expectOpaqueSurface(page.locator(".results.visible"));
    await expectNoNestedGlass(page);
  });

  test("o foco por teclado vê-se no item ativo", async ({ page }) => {
    await page.goto("/lisboa");

    // O Safari não foca ligações com Tab por defeito; o focus() depois de uma tecla mantém o focus-visible.
    await page.keyboard.press("Shift");
    await menuLink(page, "Início").focus();

    await expect(menuLink(page, "Início")).toHaveCSS("outline-style", "solid");
    await expect(menuLink(page, "Início")).toHaveCSS("outline-width", "2px");
    await expect(menuLink(page, "Início")).toHaveCSS("outline-offset", "2px");
  });

  test("com transparência reduzida, a barra fica opaca e sem desfoque", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "a preferência só se emula através do CDP, que só existe em Chromium");
    const session = await page.context().newCDPSession(page);
    await session.send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-transparency", value: "reduce" }],
    });

    await page.goto("/lisboa");

    // O filtro existe, por isso é mesmo a preferência que o desliga no CSS.
    await expect(mainMenu(page)).toHaveAttribute("data-refraction", "on");
    await expectOpaqueSurface(mainMenu(page));
  });

  test("a refração só existe em Chromium e acompanha o tamanho da barra", async ({ page, browserName }) => {
    await page.goto("/lisboa");
    const refractionFilter = mainMenu(page).locator("filter#glass-refraction");

    if (browserName !== "chromium") {
      await expect(mainMenu(page)).not.toHaveAttribute("data-refraction");
      await expect(refractionFilter).toHaveCount(0);
      await expectGlass(mainMenu(page));
      return;
    }

    await expect(mainMenu(page)).toHaveCSS("backdrop-filter", /blur\(.+url\("#glass-refraction"\)/);
    await expectFilterWidthToMatchMenu(page, refractionFilter);

    await page.setViewportSize({ width: 600, height: 800 });
    await expectFilterWidthToMatchMenu(page, refractionFilter);
  });

  for (const theme of ["light", "dark"]) {
    test(`com contraste aumentado, a barra fica opaca e com contorno forte (${theme})`, async ({ page }) => {
      await page.emulateMedia({ contrast: "more" });
      await page.addInitScript((savedTheme) => localStorage.setItem("metro-theme", savedTheme), theme);
      await page.goto("/lisboa");
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      const inkColor = await page.evaluate(() => getComputedStyle(document.body).color);

      await expectOpaqueSurface(mainMenu(page));
      await expect(mainMenu(page)).toHaveCSS("border-top-color", inkColor);
    });
  }
});
