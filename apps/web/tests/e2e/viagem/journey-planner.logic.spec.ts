import { mockPlacesNotConfigured } from "../fixtures/api-mocks";
import { expect, test } from "../fixtures/test";
import { destinationOptions, planJourneyToOceanario } from "../helpers/journey";

test.describe("planeador de viagem (dados)", () => {
  test("calcula o transbordo e a saída recomendada", async ({ page }) => {
    await planJourneyToOceanario(page);

    await expect(page.locator(".journey-summary__meta")).toContainText("1 transbordos");
    await expect(page.locator(".journey-leg")).toHaveCount(2);
    await expect(page.locator(".journey-leg").first()).toContainText("Marquês de Pombal");
    await expect(page.locator(".journey-leg").last()).toContainText("Transbordo para a linha Vermelha");
    await expect(page.locator(".journey-access")).toContainText("Saída principal");
  });

  test("usa os tempos reais da estação de partida", async ({ page }) => {
    await planJourneyToOceanario(page);

    await expect(page.locator(".journey-upcoming-trains").first()).toHaveClass(/live/);
    await expect(page.locator(".journey-upcoming-trains").first()).toContainText("Tempo real");
  });

  test("pede para escolher um destino da lista quando o texto não corresponde a nada", async ({ page }) => {
    await page.goto("/lisboa/viagem");
    await page.getByLabel("Estação de início").selectOption({ label: "Marquês de Pombal" });
    await page.getByRole("combobox", { name: "Para onde vais?" }).fill("Sítio inventado");
    await page.getByRole("combobox", { name: "Para onde vais?" }).press("Escape");
    await page.getByRole("button", { name: "Pesquisar viagem" }).click();

    await expect(page.locator(".journey-error"))
      .toHaveText("Seleciona um destino da lista de sugestões antes de pesquisar a viagem.");
  });

  test("continua a sugerir estações quando a pesquisa de locais não está configurada", async ({ page }) => {
    await mockPlacesNotConfigured(page);

    await page.goto("/lisboa/viagem");
    await page.getByRole("combobox", { name: "Para onde vais?" }).fill("Alameda");

    await expect(page.getByRole("status").filter({ hasText: "A pesquisa de locais ainda não está configurada." }))
      .toBeVisible();
    await expect(destinationOptions(page).getByRole("option", { name: /Alameda/ }))
      .toBeVisible();
  });

  test("pede pelo menos 3 caracteres para procurar locais", async ({ page }) => {
    await page.goto("/lisboa/viagem");

    await page.getByRole("combobox", { name: "Para onde vais?" }).fill("x");

    await expect(page.getByText("Escreve pelo menos 3 caracteres para procurar locais.")).toBeVisible();
  });
});
