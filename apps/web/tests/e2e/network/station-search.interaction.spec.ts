import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/test";
import { ancestorsClippingFocusRing } from "../helpers/focus";

const MARQUES_DE_POMBAL_PATH = /\/lisboa\/estacoes\/marques-de-pombal$/;
const MARQUES_DE_POMBAL_COORDINATES = { latitude: 38.7246, longitude: -9.15 };
// Códigos de GeolocationPositionError.
const PERMISSION_DENIED = 1;
const POSITION_UNAVAILABLE = 2;
const TIMEOUT = 3;

test.describe("pesquisa de estação", () => {
  test("abre a estação escolhida nas sugestões", { tag: "@todos-dispositivos" }, async ({ page }) => {
    await page.goto("/lisboa");

    await page.getByLabel("Estação", { exact: true }).fill("marq");
    await page.getByRole("button", { name: /Marquês de Pombal/ }).click();

    await expect(page).toHaveURL(MARQUES_DE_POMBAL_PATH);
    await expect(page.getByRole("heading", { name: "Marquês de Pombal" })).toBeVisible();
  });

  test("o contorno de foco das sugestões vê-se por inteiro", async ({ page, isMobile }) => {
    test.skip(isMobile, "No WebKit móvel, o Tab não passa pelos botões.");
    await page.goto("/lisboa");

    await page.getByLabel("Estação", { exact: true }).fill("mar");
    await page.keyboard.press("Tab");

    const suggestion = page.getByRole("button", { name: /Marquês de Pombal/ });
    await expect(suggestion).toBeFocused();
    await expect(suggestion).toHaveCSS("outline-style", "solid");
    expect(await ancestorsClippingFocusRing(suggestion)).toEqual([]);
  });

  test("abre a estação ao carregar em Enter com o nome completo", { tag: "@todos-dispositivos" }, async ({ page }) => {
    await page.goto("/lisboa");

    await page.getByLabel("Estação", { exact: true }).fill("Marquês de Pombal");
    await page.getByLabel("Estação", { exact: true }).press("Enter");

    await expect(page).toHaveURL(MARQUES_DE_POMBAL_PATH);
  });

  test("abre a estação escolhida na lista", async ({ page }) => {
    await page.goto("/lisboa");

    await page.getByLabel("Escolher estação").selectOption({ label: "Marquês de Pombal" });

    await expect(page).toHaveURL(MARQUES_DE_POMBAL_PATH);
  });

  test("não mostra sugestões para uma pesquisa sem resultados", async ({ page }) => {
    await page.goto("/lisboa");

    await page.getByLabel("Estação", { exact: true }).fill("zzzz");

    await expect(page.locator("#station-suggestions")).toBeHidden();
  });

  test("volta ao início com Mudar estação", async ({ page }) => {
    await page.goto("/lisboa/estacoes/marques-de-pombal");

    await page.getByRole("link", { name: "Mudar estação" }).click();

    await expect(page).toHaveURL(/\/lisboa$/);
  });

  test.describe("com localização", () => {
    test.use({ geolocation: MARQUES_DE_POMBAL_COORDINATES, permissions: ["geolocation"] });

    test("abre a estação mais próxima", { tag: "@todos-dispositivos" }, async ({ page }) => {
      await page.goto("/lisboa");

      await page.getByRole("button", { name: "Usar estação mais próxima" }).click();

      await expect(page).toHaveURL(MARQUES_DE_POMBAL_PATH);
    });
  });

  test.describe("sem localização", () => {
    test("pede para permitir a localização quando é recusada", async ({ page }) => {
      await failGeolocation(page, PERMISSION_DENIED);
      await page.goto("/lisboa");

      await page.getByRole("button", { name: "Usar estação mais próxima" }).click();

      await expect(page.getByRole("button", { name: "Permite a localização" })).toBeVisible();
      await expect(page).toHaveURL(/\/lisboa$/);
    });

    test("avisa quando o browser não tem localização", async ({ page }) => {
      await page.addInitScript(() => {
        Object.defineProperty(navigator, "geolocation", { value: undefined, configurable: true });
      });
      await page.goto("/lisboa");

      await page.getByRole("button", { name: "Usar estação mais próxima" }).click();

      await expect(page.getByRole("button", { name: "Localização indisponível" })).toBeVisible();
    });

    test("avisa quando a posição não está disponível", async ({ page }) => {
      await failGeolocation(page, POSITION_UNAVAILABLE);
      await page.goto("/lisboa");

      await page.getByRole("button", { name: "Usar estação mais próxima" }).click();

      await expect(page.getByRole("button", { name: "Localização indisponível" })).toBeVisible();
    });

    // No Porto, para cobrir também a outra rede: o componente é partilhado.
    test("sugere tentar de novo quando o tempo se esgota", async ({ page }) => {
      await failGeolocation(page, TIMEOUT);
      await page.goto("/porto");

      await page.getByRole("button", { name: "Usar estação mais próxima" }).click();

      await expect(page.getByRole("button", { name: "A localização demorou. Tenta de novo" })).toBeVisible();
    });
  });
});

/**
 * Faz o pedido de localização falhar com o código indicado. Simula o erro em vez de recusar a permissão no
 * contexto, porque cada motor (Chromium, WebKit) trata de forma diferente uma permissão que não foi concedida.
 */
async function failGeolocation(page: Page, errorCode: number) {
  await page.addInitScript((code) => {
    navigator.geolocation.getCurrentPosition = (_onSuccess, onError) => onError?.({
      code,
      message: "Erro simulado nos testes e2e.",
      PERMISSION_DENIED: 1,
      POSITION_UNAVAILABLE: 2,
      TIMEOUT: 3,
    });
  }, errorCode);
}
