import { WEB_PUSH_STORAGE_KEY } from "@/app/(metro)/[network]/lib/web-push";
import { mockApiFailure } from "../fixtures/api-mocks";
import { seedLocalStorage } from "../fixtures/storage";
import { expect, test } from "../fixtures/test";
import {
  ACTIVE_PREFERENCES,
  openWithLostNotifications,
  pushLossNotice,
  readWebPushPreferences,
  simulateWebPush,
} from "../helpers/web-push";

test.describe("aviso de notificações desativadas (dados)", () => {
  test("se o servidor falhar ao abrir, não avisa nem altera as preferências", async ({ page }) => {
    await simulateWebPush(page, { permission: "granted" });
    await seedLocalStorage(page, { [WEB_PUSH_STORAGE_KEY]: JSON.stringify(ACTIVE_PREFERENCES) });
    await mockApiFailure(page, "webNotifications");
    const failedRequest = page.waitForResponse("**/api/web/notifications");
    await page.goto("/lisboa/linhas");
    await failedRequest;

    // O botão da linha só fica disponível no fim da verificação inicial.
    await expect(page.getByRole("button", { name: "Desativar alertas da Linha Azul" })).toBeEnabled();
    await expect(pushLossNotice(page)).toHaveCount(0);
    expect(await readWebPushPreferences(page)).toEqual(ACTIVE_PREFERENCES);
  });

  test("se Reativar falhar, mantém o aviso e mostra o motivo", async ({ page }) => {
    await openWithLostNotifications(page, "/lisboa/linhas", { permission: "granted" });
    await mockApiFailure(page, "webNotifications");

    await page.getByRole("button", { name: "Reativar" }).click();

    await expect(pushLossNotice(page)).toContainText("Não foi possível sincronizar as notificações com o servidor.");
    await expect(page.getByRole("button", { name: "Reativar" })).toBeVisible();
  });

  test("funciona só com o teclado e não rouba o foco", async ({ page }) => {
    await openWithLostNotifications(page, "/lisboa/linhas", { permission: "granted" });
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);

    const reactivateButton = page.getByRole("button", { name: "Reativar" });
    await page.getByRole("link", { name: "Definições", exact: true }).filter({ visible: true }).focus();
    await page.keyboard.press("Tab");
    await expect(reactivateButton).toBeFocused();
    await expect(reactivateButton).toHaveCSS("outline-style", "solid");
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: "Dispensar" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(pushLossNotice(page)).toHaveCount(0);
  });

  test("no Porto não aparece nem altera as preferências de Lisboa", async ({ page }) => {
    await simulateWebPush(page, { permission: "granted" });
    await seedLocalStorage(page, { [WEB_PUSH_STORAGE_KEY]: JSON.stringify(ACTIVE_PREFERENCES) });
    await page.goto("/porto/definicoes");
    await expect(page.getByText("A atualizar…")).toBeHidden();

    await expect(pushLossNotice(page)).toHaveCount(0);
    expect(await readWebPushPreferences(page)).toEqual(ACTIVE_PREFERENCES);
  });

  test("sem aviso, a região vazia não ocupa espaço na página", async ({ page }) => {
    await page.goto("/lisboa/linhas");

    const gapPx = await page.evaluate(() => {
      const menu = document.querySelector(".main-menu")?.getBoundingClientRect();
      const view = document.querySelector(".view.active")?.getBoundingClientRect();
      return menu && view ? view.top - menu.bottom : null;
    });
    expect(gapPx).toBe(16);
  });
});
