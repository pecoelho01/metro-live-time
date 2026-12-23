import type { Locator, Page } from "@playwright/test";
import { expect, test } from "../fixtures/test";
import { seedLocalStorage } from "../fixtures/storage";
import { mockMetroApi } from "../fixtures/api-mocks";
import { expectOpaqueSurface } from "../helpers/glass";

/** Opacidade do vidro fino no nível 0, no tema claro (`--glass-opacity-min` em glass.css). */
const MINIMUM_LIGHT_GLASS_ALPHA = 0.48;
const MINIMUM_DARK_GLASS_ALPHA = 0.62;
/** Diálogos e menus no nível 0 (`--glass-opacity-thick-min`). */
const MINIMUM_THICK_GLASS_ALPHA = 0.82;
/** Vidro fino no nível por omissão (25), no tema claro. */
const DEFAULT_LIGHT_GLASS_ALPHA = 0.61;

function themeOption(page: Page, name: "Sistema" | "Claro" | "Escuro") {
  return page.getByRole("radio", { name, exact: true });
}

function opacitySlider(page: Page) {
  return page.getByRole("slider", { name: "Opacidade do vidro" });
}

function mainMenu(page: Page) {
  return page.getByRole("navigation", { name: "Menu principal" });
}

/** `rgb(r, g, b)` não tem canal alfa; `rgba(…)` e `color(srgb … / a)` trazem um quarto valor. */
async function backgroundAlphaOf(locator: Locator) {
  const background = await locator.evaluate((element) => getComputedStyle(element).backgroundColor);
  const channels = background.match(/[\d.]+/g) ?? [];
  return channels.length === 4 ? Number(channels[3]) : 1;
}

/** Muda o tema do dispositivo e espera que a página receba o evento, depois de a aplicação o tratar. */
async function changeDeviceScheme(page: Page, colorScheme: "light" | "dark") {
  await page.evaluate(() => {
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
      document.documentElement.dataset.schemeChangeSeen = "true";
    }, { once: true });
  });
  await page.emulateMedia({ colorScheme });
  await expect(page.locator("html")).toHaveAttribute("data-scheme-change-seen", "true");
  await page.evaluate(() => { delete document.documentElement.dataset.schemeChangeSeen; });
}

/** Faz o localStorage recusar uma operação sobre as chaves da aparência. */
async function blockAppearanceStorage(page: Page, method: "getItem" | "setItem") {
  await page.addInitScript((blockedMethod) => {
    const originalMethod = Storage.prototype[blockedMethod] as (...parameters: string[]) => string | null;
    Storage.prototype[blockedMethod] = function blockAppearance(key: string, ...rest: string[]) {
      if (key === "metro-theme" || key === "metro-glass-level") {
        throw new DOMException("Armazenamento bloqueado.", "SecurityError");
      }
      return originalMethod.call(this, key, ...rest);
    };
  }, method);
}

/**
 * Ao recarregar ou mudar de página, o WebKit comunica como erro os pré-carregamentos do Next.js (`?_rsc=`) que
 * cancela. São pedidos à própria aplicação, sem CORS, por isso esta mensagem não indica um problema da página.
 */
const CANCELLED_PREFETCH_ERROR = /\?_rsc=\S+ due to access control checks\.$/;

function collectPageErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => {
    if (!CANCELLED_PREFETCH_ERROR.test(error.message)) errors.push(error.message);
  });
  page.on("console", (message) => {
    if (message.type() === "error" && /hydrat|Minified React error/i.test(message.text())) errors.push(message.text());
  });
  return errors;
}

test.describe("definições: aparência", () => {
  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ colorScheme: "light" });
  });

  test("o tema Escuro persiste ao recarregar e noutras páginas", async ({ page }) => {
    const errors = collectPageErrors(page);
    await page.goto("/lisboa/definicoes");

    await themeOption(page, "Escuro").check();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(themeOption(page, "Escuro")).toBeChecked();

    await page.goto("/porto/linhas");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    expect(errors).toEqual([]);
  });

  test("com Sistema, o tema acompanha o dispositivo com a página aberta", async ({ page }) => {
    await page.goto("/lisboa/definicoes");
    await themeOption(page, "Escuro").check();
    await themeOption(page, "Sistema").check();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");

    await page.emulateMedia({ colorScheme: "dark" });
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

    await mainMenu(page).getByRole("link", { name: "Linhas", exact: true }).click();
    await expect(page).toHaveURL(/\/lisboa\/linhas$/);
    await page.emulateMedia({ colorScheme: "light" });
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  });

  test("um tema escolhido não muda com o dispositivo", async ({ page }) => {
    await page.goto("/lisboa/definicoes");
    await themeOption(page, "Claro").check();

    await changeDeviceScheme(page, "dark");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");

    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  });

  test("as setas do teclado mudam o tema", async ({ page }) => {
    await page.goto("/lisboa/definicoes");
    await themeOption(page, "Sistema").focus();

    await page.keyboard.press("ArrowRight");
    await expect(themeOption(page, "Claro")).toBeChecked();
    await page.keyboard.press("ArrowRight");
    await expect(themeOption(page, "Escuro")).toBeChecked();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  });

  test("a opacidade muda a barra ao vivo, persiste e respeita o mínimo", async ({ page }) => {
    await page.goto("/lisboa/definicoes");

    await opacitySlider(page).fill("100");
    await expect.poll(() => backgroundAlphaOf(mainMenu(page))).toBe(1);
    await page.reload();
    await expect(opacitySlider(page)).toHaveValue("100");
    await expect.poll(() => backgroundAlphaOf(mainMenu(page))).toBe(1);

    await opacitySlider(page).fill("0");
    await expect.poll(() => backgroundAlphaOf(mainMenu(page))).toBeCloseTo(MINIMUM_LIGHT_GLASS_ALPHA, 2);
    await page.reload();
    await expect(opacitySlider(page)).toHaveValue("0");
    await expect.poll(() => backgroundAlphaOf(mainMenu(page))).toBeCloseTo(MINIMUM_LIGHT_GLASS_ALPHA, 2);
  });

  test("sem nada guardado, o controlo e o vidro usam a mesma omissão", async ({ page }) => {
    await page.goto("/lisboa/definicoes");

    await expect(opacitySlider(page)).toHaveValue("25");
    await expect.poll(() => backgroundAlphaOf(mainMenu(page))).toBeCloseTo(DEFAULT_LIGHT_GLASS_ALPHA, 2);
  });

  test("no nível mais transparente, o tema escuro e os diálogos mantêm o seu mínimo", async ({ page }) => {
    await seedLocalStorage(page, { "metro-theme": "dark", "metro-glass-level": "0" });
    await page.goto("/lisboa/estacoes/marques-de-pombal");
    await page.locator(".results").getByRole("button", { name: "Guardar estação" }).click();

    await expect.poll(() => backgroundAlphaOf(mainMenu(page))).toBeCloseTo(MINIMUM_DARK_GLASS_ALPHA, 2);
    await expect.poll(() => backgroundAlphaOf(page.getByRole("dialog", { name: "Guardar estação" })))
      .toBeCloseTo(MINIMUM_THICK_GLASS_ALPHA, 2);
  });

  test("um separador fora das Definições acompanha as escolhas feitas noutro", async ({ page, context }) => {
    await page.goto("/lisboa");
    const settingsTab = await context.newPage();
    await settingsTab.emulateMedia({ colorScheme: "light" });
    await mockMetroApi(settingsTab);
    await settingsTab.goto("/lisboa/definicoes", { waitUntil: "networkidle" });

    // Com repetição, porque a nova página ainda pode estar a hidratar.
    await expect(async () => {
      await themeOption(settingsTab, "Claro").check();
      await themeOption(settingsTab, "Escuro").check();
      await expect(settingsTab.locator("html")).toHaveAttribute("data-theme", "dark", { timeout: 1000 });
    }).toPass();
    await opacitySlider(settingsTab).fill("100");

    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect.poll(() => backgroundAlphaOf(mainMenu(page))).toBe(1);
  });

  test("valores guardados inválidos são ignorados", async ({ page }) => {
    await seedLocalStorage(page, { "metro-theme": "azul", "metro-glass-level": "101" });
    await page.goto("/lisboa/definicoes");

    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await expect(themeOption(page, "Sistema")).toBeChecked();
    await expect(opacitySlider(page)).toHaveValue("25");
    await expect.poll(() => backgroundAlphaOf(mainMenu(page))).toBeCloseTo(DEFAULT_LIGHT_GLASS_ALPHA, 2);
  });

  test("sem poder ler o armazenamento, segue o dispositivo sem erros", async ({ page }) => {
    const errors = collectPageErrors(page);
    await blockAppearanceStorage(page, "getItem");
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/lisboa/definicoes");

    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(themeOption(page, "Sistema")).toBeChecked();
    expect(errors).toEqual([]);
  });

  test("sem poder guardar, a escolha mantém-se na página quando o dispositivo muda", async ({ page }) => {
    await blockAppearanceStorage(page, "setItem");
    await page.goto("/lisboa/definicoes");
    await themeOption(page, "Escuro").check();

    await changeDeviceScheme(page, "dark");
    await changeDeviceScheme(page, "light");

    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(themeOption(page, "Escuro")).toBeChecked();
  });

  test("com cores forçadas, o tema escolhido distingue-se dos outros", async ({ page }) => {
    await page.emulateMedia({ forcedColors: "active" });
    await page.goto("/lisboa/definicoes");
    await themeOption(page, "Claro").check();

    const optionBackgrounds = await page.locator(".settings-theme__options span").evaluateAll(
      (options) => options.map((option) => getComputedStyle(option).backgroundColor),
    );
    const [systemBackground, lightBackground, darkBackground] = optionBackgrounds;
    expect(lightBackground).not.toBe(systemBackground);
    expect(darkBackground).toBe(systemBackground);
  });

  test("com transparência reduzida, explica que o dispositivo tem prioridade", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "a preferência só se emula através do CDP, que só existe em Chromium");
    const overrideMessage = page.getByText("tem prioridade sobre este controlo");
    await page.goto("/lisboa/definicoes");
    await expect(overrideMessage).toBeHidden();

    const session = await page.context().newCDPSession(page);
    await session.send("Emulation.setEmulatedMedia", {
      features: [{ name: "prefers-reduced-transparency", value: "reduce" }],
    });

    await expect(overrideMessage).toBeVisible();
    await opacitySlider(page).fill("0");
    await expectOpaqueSurface(mainMenu(page));
  });
});
