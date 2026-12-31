import { EMPTY_SERVICE_STATUS_RESPONSE, mockServiceStatus } from "../fixtures/api-mocks";
import { expect, test } from "../fixtures/test";

test.describe("estado das fontes de dados (interação)", () => {
  test("abre a partir da página Sobre", async ({ page }) => {
    await page.goto("/lisboa/sobre");

    await page.getByRole("link", { name: "Estado das fontes de dados" }).click();

    await expect(page).toHaveURL("/status");
    await expect(page.getByRole("heading", { level: 1, name: "Estado das fontes de dados" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Fontes de dados com problemas" })).toBeVisible();
  });

  test("explica o que a página mostra", async ({ page }) => {
    await page.goto("/status");

    await expect(page.locator("main")).toContainText("Não mostra o estado da circulação.");
    await expect(page.locator("main"))
      .toContainText("A disponibilidade só desconta o tempo em que a fonte esteve em baixo.");
  });

  test("liga ao estado das linhas", async ({ page }) => {
    await page.goto("/status");

    await page.getByRole("link", { name: "Ver interrupções nas linhas" }).click();

    await expect(page).toHaveURL("/lisboa/linhas");
    await expect(page.getByRole("heading", { name: "Linhas" })).toBeVisible();
  });

  test("atualiza o estado quando se pede", async ({ page }) => {
    await page.goto("/status");
    await expect(page.getByRole("heading", { name: "Fontes de dados com problemas" })).toBeVisible();

    await mockServiceStatus(page, EMPTY_SERVICE_STATUS_RESPONSE);
    await page.getByRole("button", { name: "Atualizar", exact: true }).click();

    await expect(page.getByRole("heading", { name: "Sem dados de uma ou mais fontes" })).toBeVisible();
  });
});
