import { expect, test } from "../fixtures/test";
import { expectNoHorizontalScroll, expectTargetsOfMinimumSize } from "../helpers/layout";
import { SCREENSHOT_TAG, waitForStableRender } from "../helpers/visual";
import { seedActiveNotifications } from "../helpers/web-push";

test.describe("definições (aspeto)", () => {
  test("definições", { tag: SCREENSHOT_TAG }, async ({ page }) => {
    await page.goto("/lisboa/definicoes");
    await expect(page.getByText("A atualizar…")).toBeHidden();
    await waitForStableRender(page);

    // O texto sobre o suporte de Web Push muda com o browser, por isso fica fora da comparação.
    await expect(page).toHaveScreenshot("settings.png", {
      fullPage: true,
      mask: [page.locator(".settings-message"), page.locator(".settings-status dd").first()],
    });
  });

  test("cabe no ecrã sem scroll horizontal", async ({ page }) => {
    await page.goto("/lisboa/definicoes");
    await expect(page.getByText("A atualizar…")).toBeHidden();
    await waitForStableRender(page);

    await expectNoHorizontalScroll(page);
  });

  test("as duas caixas do estado dos alertas não se encostam", async ({ page }) => {
    await page.goto("/lisboa/definicoes");
    await expect(page.getByText("A atualizar…")).toBeHidden();
    const boxes = page.locator(".settings-status > div");
    await expect(boxes).toHaveCount(2);
    await waitForStableRender(page);

    const firstBox = await boxes.first().boundingBox();
    const secondBox = await boxes.last().boundingBox();
    if (!firstBox || !secondBox) throw new Error("O estado dos alertas tem de mostrar as duas caixas.");

    // Lado a lado em ecrãs largos, empilhadas em mobile.
    const horizontalGap = secondBox.x - (firstBox.x + firstBox.width);
    const verticalGap = secondBox.y - (firstBox.y + firstBox.height);
    expect(Math.max(horizontalGap, verticalGap)).toBeGreaterThanOrEqual(8);
  });

  test("as linhas com e sem alertas têm a mesma forma e o conteúdo centrado", async ({ page }) => {
    await seedActiveNotifications(page);
    await page.goto("/lisboa/definicoes");
    const lineButtons = page.locator(".settings-line");
    await expect(page.getByRole("button", { name: "Linha Azul Ativa" })).toBeEnabled();
    await expect(page.getByRole("button", { name: "Linha Amarela Inativa" })).toBeEnabled();
    await waitForStableRender(page);

    const shapes = await lineButtons.evaluateAll((buttons) => buttons.map((button) => {
      const bounds = button.getBoundingClientRect();
      const contentOffsets = Array.from(button.children, (child) => {
        const childBounds = child.getBoundingClientRect();
        return Math.round(childBounds.top + childBounds.height / 2 - (bounds.top + bounds.height / 2));
      });
      return { top: Math.round(bounds.top), bottom: Math.round(bounds.bottom), contentOffsets };
    }));
    const heights = new Set(shapes.map((shape) => shape.bottom - shape.top));
    const rowTops = [...new Set(shapes.map((shape) => shape.top))];
    const rowGaps = rowTops.slice(1).map((top, index) => {
      const previousRow = shapes.filter((shape) => shape.top === rowTops[index]);
      return top - Math.max(...previousRow.map((shape) => shape.bottom));
    });

    expect(shapes).toHaveLength(4);
    expect([...heights], "alturas das linhas").toHaveLength(1);
    expect(new Set(rowGaps).size, `espaços entre linhas: ${rowGaps.join(", ")}`).toBe(1);
    for (const { contentOffsets } of shapes) {
      for (const offset of contentOffsets) expect(Math.abs(offset)).toBeLessThanOrEqual(1);
    }
  });

  test("os controlos de aparência têm o tamanho mínimo", async ({ page, isMobile }) => {
    await page.goto("/lisboa/definicoes");
    await waitForStableRender(page);

    await expectTargetsOfMinimumSize(page.getByRole("region", { name: "Aparência" }), isMobile);
  });
});
