import { expect, test } from "../fixtures/test";

const SHARE_IMAGE_PATH = "/og.jpg";
const PREVIOUS_SHARE_IMAGE_PATH = "/og.png";
const PERMANENT_REDIRECT_STATUS = 308;

test.describe("imagem de partilha", () => {
  test("as páginas indicam uma imagem que existe", async ({ page, request }) => {
    await page.goto("/");

    for (const selector of ['meta[property="og:image"]', 'meta[name="twitter:image"]']) {
      await expect(page.locator(selector)).toHaveAttribute("content", new RegExp(`${SHARE_IMAGE_PATH}$`));
    }

    const response = await request.get(SHARE_IMAGE_PATH);
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toBe("image/jpeg");
  });

  test("o endereço antigo redireciona para a imagem atual", async ({ request }) => {
    const response = await request.get(PREVIOUS_SHARE_IMAGE_PATH, { maxRedirects: 0 });

    expect(response.status()).toBe(PERMANENT_REDIRECT_STATUS);
    expect(response.headers().location).toBe(SHARE_IMAGE_PATH);
  });
});
