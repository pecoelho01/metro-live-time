import { test as base, type Page } from "@playwright/test";
import { mockMetroApi } from "./api-mocks";

/** Meio-dia em Lisboa (inverno, UTC+0), dentro do horário de serviço do metro. */
export const SERVICE_HOURS_INSTANT = new Date("2026-01-15T12:00:00Z");

interface E2eOptions {
  /** Os testes de fluidez desligam o relógio fixo para medirem o tempo real dos frames. */
  hasFixedClock: boolean;
}

/**
 * Teste base de todos os e2e: fixa o relógio e responde às APIs com dados fixos antes de cada teste.
 * As estimativas de horário e o texto "Atualizado HH:MM" dependem da hora, por isso o relógio é fixo por defeito.
 */
export const test = base.extend<E2eOptions & { stableEnvironment: void }>({
  hasFixedClock: [true, { option: true }],
  // O segundo argumento chama-se `provideFixture` (e não `use`) para o ESLint não o confundir com um hook do React.
  page: async ({ page }, provideFixture) => {
    waitForHydrationOnNavigation(page);
    await provideFixture(page);
  },
  stableEnvironment: [async ({ page, hasFixedClock }, provideFixture) => {
    if (hasFixedClock) await page.clock.setFixedTime(SERVICE_HOURS_INSTANT);
    await mockMetroApi(page);
    await provideFixture();
  }, { auto: true }],
});

/**
 * O React só liga os eventos depois de o JavaScript da página carregar (hidratação). Num runner lento, escrever
 * num campo antes disso perde o valor, porque o React repõe o estado inicial. Por isso, `goto` e `reload`
 * esperam que a rede fique parada e que o React tenha hidratado o `<body>`; um teste pode pedir outro `waitUntil`.
 */
function waitForHydrationOnNavigation(page: Page) {
  const navigateWithoutWaiting = page.goto.bind(page);
  const reloadWithoutWaiting = page.reload.bind(page);

  page.goto = async (url, options) => {
    const response = await navigateWithoutWaiting(url, { waitUntil: "networkidle", ...options });
    await waitForReactHydration(page);
    return response;
  };
  page.reload = async (options) => {
    const response = await reloadWithoutWaiting({ waitUntil: "networkidle", ...options });
    await waitForReactHydration(page);
    return response;
  };
}

/**
 * O React guarda as props de cada elemento hidratado numa chave interna `__reactProps$…`. A do `<body>` só existe
 * depois de a hidratação da página terminar, o que é um sinal mais direto do que a rede parada. Se uma versão
 * futura do React mudar este nome, este passo esgota o tempo e os testes falham logo, em vez de ficarem instáveis.
 */
async function waitForReactHydration(page: Page) {
  await page.waitForFunction(() => Object.keys(document.body).some((key) => key.startsWith("__reactProps$")));
}

export { expect } from "@playwright/test";
