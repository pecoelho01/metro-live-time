import { expect, test } from "../fixtures/test";
import { expectGlass, expectNoNestedGlass, expectOpaqueSurface } from "../helpers/glass";
import { destinationOptions, PLANNER_MAINTENANCE_REASON } from "../helpers/journey";

test.describe("planeador de viagem", () => {
  test.skip(true, PLANNER_MAINTENANCE_REASON);

  test("planeia uma viagem até uma estação escolhida nas sugestões", { tag: "@todos-dispositivos" }, async ({ page }) => {
    await page.goto("/lisboa/viagem");

    await page.getByLabel("Estação de início").selectOption({ label: "Marquês de Pombal" });
    await page.getByRole("combobox", { name: "Para onde vais?" }).fill("Alameda");
    await destinationOptions(page).getByRole("option", { name: /Alameda/ }).click();
    await page.getByRole("button", { name: "Pesquisar viagem" }).click();

    await expect(page.locator(".journey-summary h2")).toHaveText("Marquês de Pombal → Alameda");
  });

  test("planeia uma viagem até um local sugerido pelo Google", async ({ page }) => {
    await page.goto("/lisboa/viagem");

    await page.getByLabel("Estação de início").selectOption({ label: "Marquês de Pombal" });
    await page.getByRole("combobox", { name: "Para onde vais?" }).fill("Oceanário");
    await destinationOptions(page).getByRole("option", { name: /Oceanário de Lisboa/ }).click();
    await expect(page.getByRole("combobox", { name: "Para onde vais?" })).toHaveValue("Oceanário de Lisboa");
    await page.getByRole("button", { name: "Pesquisar viagem" }).click();

    await expect(page.locator(".journey-summary h2")).toHaveText("Marquês de Pombal → Oceanário de Lisboa");
    await expect(page.locator(".journey-leg").last()).toContainText("Oriente");
  });

  test("as sugestões são de vidro, sobre um painel opaco", async ({ page }) => {
    await page.goto("/lisboa/viagem");
    await page.getByRole("combobox", { name: "Para onde vais?" }).fill("Alameda");

    await expect(destinationOptions(page).getByRole("option", { name: /Alameda/ })).toBeVisible();
    await expectGlass(destinationOptions(page));
    await expectOpaqueSurface(page.locator(".results.visible"));
    await expectNoNestedGlass(page);
  });

  test("escolhe uma sugestão com o teclado", async ({ page }) => {
    await page.goto("/lisboa/viagem");
    const destinationInput = page.getByRole("combobox", { name: "Para onde vais?" });

    await destinationInput.fill("Ala");
    await expect(destinationOptions(page).getByRole("option").first()).toHaveAttribute("aria-selected", "true");
    await destinationInput.press("Enter");

    await expect(destinationInput).toHaveValue("Alameda");
    await expect(destinationOptions(page)).toBeHidden();
  });

  test("Escape fecha as sugestões", async ({ page }) => {
    await page.goto("/lisboa/viagem");
    const destinationInput = page.getByRole("combobox", { name: "Para onde vais?" });

    await destinationInput.fill("Ala");
    await expect(destinationOptions(page)).toBeVisible();
    await destinationInput.press("Escape");

    await expect(destinationOptions(page)).toBeHidden();
  });
});
