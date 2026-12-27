import { expect, test } from "../fixtures/test";
import {
  ACTIVE_PREFERENCES,
  openWithLostNotifications,
  pushLossNotice,
  readWebPushPreferences,
} from "../helpers/web-push";

test.describe("aviso de notificações desativadas", () => {
  test("mantém-se ao recarregar e ao mudar de página até ser dispensado", async ({ page }) => {
    await openWithLostNotifications(page, "/lisboa/linhas", { permission: "granted" });
    await expect(pushLossNotice(page)).toContainText("As notificações foram desativadas neste dispositivo.");

    await page.reload();
    await expect(pushLossNotice(page)).toBeVisible();
    await page.getByRole("link", { name: "Sobre" }).filter({ visible: true }).click();
    await expect(page).toHaveURL(/\/lisboa\/sobre$/);
    await expect(pushLossNotice(page)).toBeVisible();

    await page.getByRole("button", { name: "Dispensar" }).click();
    await expect(pushLossNotice(page)).toHaveCount(0);
    expect(await readWebPushPreferences(page)).toEqual({ ...ACTIVE_PREFERENCES, enabled: false });

    await page.reload();
    await expect(pushLossNotice(page)).toHaveCount(0);
  });

  test("Reativar volta a ligar os alertas das mesmas linhas", async ({ page }) => {
    await openWithLostNotifications(page, "/lisboa/linhas", { permission: "granted" });

    await page.getByRole("button", { name: "Reativar" }).click();
    await expect(pushLossNotice(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Desativar alertas da Linha Azul" })).toBeEnabled();
    expect(await readWebPushPreferences(page)).toEqual(ACTIVE_PREFERENCES);

    await page.reload();
    await expect(page.getByRole("button", { name: "Desativar alertas da Linha Azul" })).toBeEnabled();
    await expect(pushLossNotice(page)).toHaveCount(0);
  });

  test("com a permissão bloqueada, leva às Definições, que explicam como a desbloquear", async ({ page }) => {
    await openWithLostNotifications(page, "/lisboa/linhas", { permission: "denied" });
    await expect(page.getByRole("button", { name: "Reativar" })).toHaveCount(0);

    await page.getByRole("link", { name: "Ver Definições" }).click();
    await expect(page).toHaveURL(/\/lisboa\/definicoes$/);
    await expect(page.getByText("A permissão está bloqueada.")).toBeVisible();
    // Nas Definições o motivo aparece só no cartão das notificações.
    await expect(page.getByText("A permissão deixou de estar ativa.")).toBeVisible();
    await expect(pushLossNotice(page)).toHaveCount(0);
  });
});
