import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/test";

async function overrideNotificationPermission(page: Page, permission: NotificationPermission) {
  await page.addInitScript((forcedPermission) => {
    Object.defineProperty(Notification, "permission", { get: () => forcedPermission });
  }, permission);
}

test.describe("definições (dados)", () => {
  test("mostra o estado inicial das notificações", async ({ page }) => {
    // O Chromium headless recusa notificações por defeito; um browser novo começa em "default".
    await overrideNotificationPermission(page, "default");
    await page.goto("/lisboa/definicoes");

    const notificationStatus = page.locator(".settings-status");
    await expect(notificationStatus).toContainText("Ainda não pedida");
    await expect(notificationStatus).toContainText("0 de 4");
  });

  test("explica como desbloquear a permissão recusada", async ({ page }) => {
    await overrideNotificationPermission(page, "denied");

    await page.goto("/lisboa/definicoes");

    await expect(page.locator(".settings-status")).toContainText("Bloqueada");
    await expect(page.getByText("A permissão está bloqueada.")).toBeVisible();
  });

  test("explica que o Porto ainda não tem alertas", async ({ page }) => {
    await page.goto("/porto/definicoes");

    await expect(page.getByText("Os alertas de estado ainda não estão disponíveis no Metro do Porto")).toBeVisible();
    await expect(page.getByRole("switch")).toBeDisabled();
  });
});
