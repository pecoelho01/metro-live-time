import { expect, SERVICE_HOURS_INSTANT, test } from "../fixtures/test";
import { menuLink } from "../helpers/navigation";

const REDIRECT_DELAY_MS = 5000;

test.describe("viagem em manutenção", () => {
  for (const network of ["lisboa", "porto"]) {
    test(`avisa e volta ao início ao fim de 5 segundos (${network})`, async ({ page }) => {
      await page.clock.install({ time: SERVICE_HOURS_INSTANT });
      await page.goto(`/${network}`);
      await menuLink(page, "Viagem").click();
      const heading = page.getByRole("heading", { name: "Em manutenção", exact: true });
      await expect(heading).toBeVisible();
      await expect(page).toHaveURL(new RegExp(`/${network}/viagem$`));

      await page.clock.runFor(REDIRECT_DELAY_MS);

      await expect(page).toHaveURL(new RegExp(`/${network}$`));
      await expect(heading).toBeHidden();
      await expect(menuLink(page, "Início")).toHaveAttribute("aria-current", "page");
    });
  }

  test("não redireciona quem já abriu outra secção", async ({ page }) => {
    await page.clock.install({ time: SERVICE_HOURS_INSTANT });
    await page.goto("/lisboa/viagem");
    await menuLink(page, "Linhas").click();
    await expect(page.getByRole("heading", { name: "Linhas", exact: true })).toBeVisible();

    await page.clock.runFor(REDIRECT_DELAY_MS);

    await expect(page).toHaveURL(/\/lisboa\/linhas$/);
  });
});
