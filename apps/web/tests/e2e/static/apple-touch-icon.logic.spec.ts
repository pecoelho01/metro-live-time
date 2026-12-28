import { expect, test } from "../fixtures/test";

const ICON_PATH = "/assets/apple-touch-icon.png";
const ICON_SIZE = 180;
// Posições no cabeçalho de um PNG (bloco IHDR).
const PNG_WIDTH_OFFSET = 16;
const PNG_HEIGHT_OFFSET = 20;
const PNG_COLOR_TYPE_OFFSET = 25;
const PNG_COLOR_TYPE_RGB = 2;

test("o ícone do ecrã principal do iOS é um PNG opaco com o tamanho indicado", async ({ page, request }) => {
  await page.goto("/");

  const iconLink = page.locator('link[rel="apple-touch-icon"]');
  await expect(iconLink).toHaveAttribute("href", ICON_PATH);
  await expect(iconLink).toHaveAttribute("sizes", `${ICON_SIZE}x${ICON_SIZE}`);

  const response = await request.get(ICON_PATH);
  expect(response.status()).toBe(200);
  expect(response.headers()["content-type"]).toBe("image/png");

  const image = await response.body();
  expect(image.readUInt32BE(PNG_WIDTH_OFFSET)).toBe(ICON_SIZE);
  expect(image.readUInt32BE(PNG_HEIGHT_OFFSET)).toBe(ICON_SIZE);
  // Sem canal alfa, porque o iOS não mostra transparência.
  expect(image.readUInt8(PNG_COLOR_TYPE_OFFSET)).toBe(PNG_COLOR_TYPE_RGB);
});
