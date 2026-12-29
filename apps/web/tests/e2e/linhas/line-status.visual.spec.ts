import type { Locator, Page } from "@playwright/test";
import { mockApiFailure, mockInterruptedLines } from "../fixtures/api-mocks";
import { expect, test } from "../fixtures/test";
import { expectNoHorizontalScroll, expectTouchHitArea } from "../helpers/layout";
import { SCREENSHOT_TAG, waitForStableRender } from "../helpers/visual";
import { lineNotificationFailure, openLinesWithActiveNotifications } from "../helpers/web-push";

async function waitForLineStatus(page: Page) {
  await expect(page.locator(".line-status")).not.toContainText(/a consultar/i);
}

/** O que sai do cartão, o que fica por baixo do sino e o ponto de estado deformado. O texto é medido linha a linha. */
function cardLayoutProblems(card: Locator) {
  return card.evaluate((element) => {
    const cardBounds = element.getBoundingClientRect();
    const bell = element.querySelector(".line-notification-button");
    const led = element.querySelector(".status-led");
    if (!bell || !led) return ["o cartão tem de mostrar o sino e o ponto de estado"];

    const bellBounds = bell.getBoundingClientRect();
    const contentSelector = ".status-code, .status-chevron, .status-state strong, .status-detail";
    const problems = Array.from(element.querySelectorAll(contentSelector)).flatMap((content) => {
      const textRange = document.createRange();
      textRange.selectNodeContents(content);
      const boxes = [content.getBoundingClientRect(), ...textRange.getClientRects()];
      const isOutsideCard = boxes.some((box) => box.right > cardBounds.right);
      const isUnderBell = boxes.some((box) => box.right > bellBounds.left && box.left < bellBounds.right
        && box.bottom > bellBounds.top && box.top < bellBounds.bottom);
      const name = content.textContent || content.className;
      return [
        ...(isOutsideCard ? [`fora do cartão: ${name}`] : []),
        ...(isUnderBell ? [`por baixo do sino: ${name}`] : []),
      ];
    });
    const ledBounds = led.getBoundingClientRect();
    if (ledBounds.width !== ledBounds.height) problems.push(`ponto de ${ledBounds.width}×${ledBounds.height}`);
    return problems;
  });
}

test.describe("estado das linhas (aspeto)", () => {
  test("linhas operacionais", { tag: SCREENSHOT_TAG }, async ({ page }) => {
    await page.goto("/lisboa/linhas");
    await expect(page.getByText("Operacional").first()).toBeVisible();
    await waitForLineStatus(page);
    await waitForStableRender(page);

    await expect(page).toHaveScreenshot("lines-operational.png", { fullPage: true });
  });

  test("linha com circulação interrompida", { tag: SCREENSHOT_TAG }, async ({ page }) => {
    await mockInterruptedLines(page, ["verde"]);
    await page.goto("/lisboa/linhas");
    await expect(page.getByText("Circulação interrompida")).toBeVisible();
    await waitForLineStatus(page);
    await waitForStableRender(page);

    await expect(page.locator(".line-status")).toHaveScreenshot("lines-disrupted.png");
  });

  test("cabe no ecrã sem scroll horizontal", async ({ page }) => {
    await page.goto("/lisboa/linhas");
    await waitForLineStatus(page);
    await waitForStableRender(page);

    await expectNoHorizontalScroll(page);
  });

  test("cabe no ecrã sem scroll horizontal quando o histórico falha", async ({ page }) => {
    await mockApiFailure(page, "interruptions");
    await page.goto("/lisboa/linhas");
    await expect(page.getByText("Histórico indisponível")).toHaveCount(4);
    await waitForStableRender(page);

    await expectNoHorizontalScroll(page);
  });

  test("cabe no ecrã sem scroll horizontal quando o estado não foi atualizado", async ({ page }) => {
    await page.goto("/lisboa/linhas");
    await waitForLineStatus(page);
    await mockApiFailure(page, "status");
    await page.getByRole("button", { name: "Atualizar", exact: true }).click();
    await expect(page.getByText("Não foi possível atualizar. Este é o último estado conhecido.")).toBeVisible();
    await waitForStableRender(page);

    await expectNoHorizontalScroll(page);
  });

  test("o sino fica centrado no botão, com os alertas da linha ativos ou não", async ({ page }) => {
    await openLinesWithActiveNotifications(page);
    await waitForStableRender(page);

    for (const name of ["Desativar alertas da Linha Azul", "Ativar alertas da Linha Amarela"]) {
      const button = page.getByRole("button", { name, exact: true });
      const buttonBox = await button.boundingBox();
      const iconBox = await button.locator("svg").boundingBox();
      if (!buttonBox || !iconBox) throw new Error(`O botão "${name}" tem de mostrar o sino.`);

      expect(iconBox.x + iconBox.width / 2, name).toBeCloseTo(buttonBox.x + buttonBox.width / 2, 0);
      expect(iconBox.y + iconBox.height / 2, name).toBeCloseTo(buttonBox.y + buttonBox.height / 2, 0);
    }
  });

  test("o sino fica centrado com o ícone do comboio em todos os cartões", async ({ page }) => {
    await page.goto("/lisboa/linhas");
    await waitForLineStatus(page);
    await waitForStableRender(page);

    const cards = page.locator("article.status-card");
    await expect(cards).toHaveCount(4);
    for (const card of await cards.all()) {
      const bellBox = await card.locator(".line-notification-button").boundingBox();
      const iconBox = await card.locator(".status-train-icon").boundingBox();
      if (!bellBox || !iconBox) throw new Error("O cartão tem de mostrar o sino e o ícone do comboio.");

      const offset = bellBox.y + bellBox.height / 2 - (iconBox.y + iconBox.height / 2);
      expect(Math.abs(offset)).toBeLessThanOrEqual(1);
    }
  });

  test("o sino do Porto fica centrado com o nome da linha", async ({ page }) => {
    await page.goto("/porto/linhas");
    await waitForStableRender(page);

    const cards = page.locator("article.status-card--estimated");
    await expect(cards).toHaveCount(7);
    for (const card of await cards.all()) {
      const bellBox = await card.locator(".line-notification-button").boundingBox();
      const nameBox = await card.locator(".status-code").boundingBox();
      if (!bellBox || !nameBox) throw new Error("O cartão tem de mostrar o sino e o nome da linha.");

      const offset = bellBox.y + bellBox.height / 2 - (nameBox.y + nameBox.height / 2);
      expect(Math.abs(offset)).toBeLessThanOrEqual(2);
    }
  });

  test("o sino tem área de toque de 44 px em ecrãs táteis", async ({ page, isMobile }) => {
    test.skip(!isMobile, "Com rato bastam os 36 px do botão.");
    await page.goto("/lisboa/linhas");
    await waitForLineStatus(page);
    await waitForStableRender(page);

    const bells = page.locator(".line-notification-button");
    await expect(bells).toHaveCount(4);
    for (const bell of await bells.all()) await expectTouchHitArea(bell);
  });

  test("o conteúdo dos cartões não sai do cartão nem fica por baixo do sino", async ({ page }) => {
    await mockInterruptedLines(page, ["verde"]);
    await page.goto("/lisboa/linhas");
    await expect(page.getByText("Circulação interrompida")).toBeVisible();
    await waitForLineStatus(page);
    await waitForStableRender(page);

    const cards = page.locator("article.status-card");
    await expect(cards).toHaveCount(4);
    for (const card of await cards.all()) {
      expect(await cardLayoutProblems(card)).toEqual([]);
    }
  });

  test("a falha dos alertas cabe no cartão, sem tapar o sino nem o estado", async ({ page }) => {
    await openLinesWithActiveNotifications(page);
    await waitForLineStatus(page);
    await mockApiFailure(page, "webNotifications");
    const azulCard = page.locator("article.status-card").filter({ hasText: "Linha Azul" });
    await page.getByRole("button", { name: "Desativar alertas da Linha Azul" }).click();
    await expect(lineNotificationFailure(page, "Azul")).toBeVisible();
    await waitForStableRender(page);

    await expectNoHorizontalScroll(page);
    const cardBox = await azulCard.boundingBox();
    const noticeBox = await azulCard.locator(".notice").boundingBox();
    const toggleBox = await azulCard.locator(".status-card__toggle").boundingBox();
    const historyBox = await azulCard.locator(".status-history").boundingBox();
    if (!cardBox || !noticeBox || !toggleBox || !historyBox) {
      throw new Error("O cartão tem de mostrar o estado, o aviso e o histórico.");
    }
    // O cartão corta o que passa das margens, sem criar scroll horizontal.
    expect(noticeBox.x + noticeBox.width).toBeLessThan(cardBox.x + cardBox.width);
    expect(noticeBox.y).toBeGreaterThanOrEqual(toggleBox.y + toggleBox.height);
    expect(noticeBox.y + noticeBox.height).toBeLessThanOrEqual(historyBox.y);
  });
});
