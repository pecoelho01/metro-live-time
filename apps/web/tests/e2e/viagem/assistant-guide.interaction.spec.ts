import type { Page } from "@playwright/test";
import { expect, SERVICE_HOURS_INSTANT, test } from "../fixtures/test";
import { menuLink } from "../helpers/navigation";

const MCP_SERVER_URL = "https://metro-live-time.vercel.app/mcp";
const GUIDE_HEADING = "Planeia a viagem com a tua IA";
// Mais do que os 5 segundos ao fim dos quais o antigo ecrã de manutenção voltava ao início.
const AFTER_FORMER_REDIRECT_MS = 6000;

// Cada motor tem as suas permissões de clipboard; a substituição guarda o texto da mesma forma em todos.
async function recordClipboardWrites(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (text: string) => { Object.assign(window, { e2eCopiedText: text }); } },
    });
  });
}

function copiedText(page: Page) {
  return page.evaluate(() => (window as unknown as { e2eCopiedText?: string }).e2eCopiedText);
}

test.describe("guia do assistente de IA", () => {
  test("abre pelo menu, copia o endereço e troca de assistente", { tag: "@todos-dispositivos" }, async ({ page }) => {
    await recordClipboardWrites(page);
    await page.goto("/lisboa");
    await menuLink(page, "Viagem").click();
    await expect(page.getByRole("heading", { name: GUIDE_HEADING, exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Copiar", exact: true }).click();
    await expect(page.getByRole("button", { name: "Copiado", exact: true })).toBeVisible();
    expect(await copiedText(page)).toBe(MCP_SERVER_URL);

    await expect(page.getByRole("tabpanel")).toContainText("Add custom MCP server");
    await page.getByRole("tab", { name: "Claude" }).click();
    await expect(page.getByRole("tabpanel")).toContainText("Add custom connector");
  });

  for (const network of ["lisboa", "porto"]) {
    test(`continua na página depois de abrir pelo menu (${network})`, async ({ page }) => {
      await page.clock.install({ time: SERVICE_HOURS_INSTANT });
      await page.goto(`/${network}`);
      await menuLink(page, "Viagem").click();
      const heading = page.getByRole("heading", { name: GUIDE_HEADING, exact: true });
      await expect(heading).toBeVisible();

      await page.clock.runFor(AFTER_FORMER_REDIRECT_MS);

      await expect(page).toHaveURL(new RegExp(`/${network}/viagem$`));
      await expect(heading).toBeVisible();
    });
  }

  test("em Lisboa fala de tempos reais e do estado das linhas", async ({ page }) => {
    await page.goto("/lisboa/viagem");

    await expect(page.getByText("Como está a linha Verde?")).toBeVisible();
    await expect(page.getByText("Os tempos são reais, ou estimados quando o Metro não os disponibiliza.")).toBeVisible();
  });

  test("no Porto fala só de estimativas e não sugere o estado das linhas", async ({ page }) => {
    await page.goto("/porto/viagem");

    await expect(page.getByText("Os tempos são sempre estimados.")).toBeVisible();
    await expect(page.getByText("Quando passa o próximo metro na Casa da Música?")).toBeVisible();
    await expect(page.getByText(/Como está a linha/)).toHaveCount(0);
  });
});
