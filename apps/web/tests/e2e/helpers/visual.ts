import type { Page } from "@playwright/test";

/**
 * Marca os testes que comparam capturas de ecrã. Só correm nos projetos `desktop` e `mobile`, no tema claro,
 * para manter poucas capturas de referência; as verificações de layout correm em todos os dispositivos.
 */
export const SCREENSHOT_TAG = "@captura";

/**
 * Espera que as fontes e as imagens estejam carregadas, para a captura não variar. Não usa `networkidle`:
 * no WebKit, o iframe do Google Maps (bloqueado nos testes) pode impedir a rede de ficar parada.
 */
export async function waitForStableRender(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => Array.from(document.images).every((image) => image.complete));
}
