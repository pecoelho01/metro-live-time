import { test as base, type Page, type TestInfo } from "@playwright/test";
import { mockMetroApi } from "./api-mocks";

/** Meio-dia em Lisboa (inverno, UTC+0), dentro do horário de serviço do metro. */
export const SERVICE_HOURS_INSTANT = new Date("2026-01-15T12:00:00Z");

const HYDRATABLE_CONTROLS = "a[href], button, input, select, textarea";
const TIMER_FUNCTIONS = ["setTimeout", "setInterval", "requestAnimationFrame", "requestIdleCallback"];

// No WebKit, um prefetch do Next (`_rsc`) cancelado por uma navegação chega ao "pageerror" com esta mensagem. O Next
// trata a falha e o pedido é da própria origem, por isso não é um erro da aplicação.
const CANCELLED_PREFETCH_ERROR = /^\/127\.0\.0\.1:\d+\/\S*[?&]_rsc=\S+ due to access control checks\.$/;

interface E2eOptions {
  /** Os testes de fluidez desligam o relógio fixo para medirem o tempo real dos frames. */
  hasFixedClock: boolean;
  /**
   * Erro de JavaScript que o próprio teste provoca: `test.use({ allowedPageError: /mensagem/ })` no `describe`
   * que o espera. Qualquer outro erro não tratado faz o teste falhar.
   */
  allowedPageError: RegExp | null;
}

interface E2eFixtures {
  /** Problemas detetados no teste atual; se não estiver vazia no fim, o teste falha. */
  unexpectedProblems: string[];
  stableEnvironment: void;
}

/**
 * Teste base de todos os e2e: fixa o relógio, responde às APIs com dados fixos e falha o teste quando há um pedido
 * sem mock ou um erro de JavaScript não tratado.
 * As estimativas de horário e o texto "Atualizado HH:MM" dependem da hora, por isso o relógio é fixo por defeito.
 */
export const test = base.extend<E2eOptions & E2eFixtures>({
  hasFixedClock: [true, { option: true }],
  allowedPageError: [null, { option: true }],
  // O segundo argumento chama-se `provideFixture` (e não `use`) para o ESLint não o confundir com um hook do React.
  page: async ({ page }, provideFixture) => {
    waitForHydrationOnNavigation(page);
    await provideFixture(page);
  },
  // O Playwright exige um objeto desestruturado como primeiro argumento, mesmo sem dependências.
  unexpectedProblems: async ({}, provideFixture) => {
    await provideFixture([]);
  },
  stableEnvironment: [async ({ page, hasFixedClock, allowedPageError, unexpectedProblems }, provideFixture, testInfo) => {
    page.on("pageerror", (error) => {
      if (isCancelledPrefetchError(error.message) || allowedPageError?.test(error.message)) return;
      unexpectedProblems.push(`Erro de JavaScript não tratado: ${error.message}`);
    });
    if (hasFixedClock) {
      await page.clock.setFixedTime(SERVICE_HOURS_INSTANT);
      await reportTimerErrors(page);
    }
    await mockMetroApi(page, (request) => {
      unexpectedProblems.push(`Pedido sem mock: ${request.method()} ${new URL(request.url()).pathname}`);
    });
    await provideFixture();
    failOnUnexpectedProblems(unexpectedProblems, testInfo);
  }, { auto: true }],
});

/**
 * O relógio fixo substitui os temporizadores e apanha os erros lançados nos seus callbacks, que ficam só na consola e
 * não chegam ao "pageerror". `reportError` volta a comunicá-los como erros não tratados. Tem de ser chamado depois de
 * `setFixedTime`, para envolver os temporizadores já substituídos.
 */
async function reportTimerErrors(page: Page) {
  await page.addInitScript((timerNames) => {
    type TimerCallback = (...callbackArguments: unknown[]) => void;

    function reportingErrors(callback: TimerCallback) {
      return (...callbackArguments: unknown[]) => {
        try {
          callback(...callbackArguments);
        } catch (error) {
          window.reportError(error);
        }
      };
    }

    for (const timerName of timerNames) {
      const schedule: unknown = Reflect.get(window, timerName);
      if (typeof schedule !== "function") continue;

      Reflect.set(window, timerName, (callback: TimerCallback | string, ...otherArguments: unknown[]) => {
        const reportingCallback = typeof callback === "function" ? reportingErrors(callback) : callback;
        return schedule.call(window, reportingCallback, ...otherArguments);
      });
    }
  }, TIMER_FUNCTIONS);
}

export function isCancelledPrefetchError(message: string) {
  return CANCELLED_PREFETCH_ERROR.test(message);
}

export function failOnUnexpectedProblems(problems: string[], testInfo: Pick<TestInfo, "expectedStatus">) {
  if (problems.length === 0) return;

  // Num `test.fail` espera-se "failed", e este erro contaria como a falha esperada e passaria despercebido.
  testInfo.expectedStatus = "passed";
  throw new Error(`Problemas detetados durante o teste:\n${problems.join("\n")}`);
}

/**
 * O React só liga os eventos depois de o JavaScript da página carregar (hidratação). Num runner lento, escrever
 * num campo antes disso perde o valor, porque o React repõe o estado inicial. Por isso, `goto` e `reload`
 * esperam que os controlos da página estejam hidratados. Não esperam pelos dados pedidos pelo cliente: um teste
 * que dependa deles tem de os esperar com uma asserção.
 */
function waitForHydrationOnNavigation(page: Page) {
  const navigateWithoutWaiting = page.goto.bind(page);
  const reloadWithoutWaiting = page.reload.bind(page);

  page.goto = async (url, options) => {
    const response = await navigateWithoutWaiting(url, options);
    await waitForReactHydration(page);
    return response;
  };
  page.reload = async (options) => {
    const response = await reloadWithoutWaiting(options);
    await waitForReactHydration(page);
    return response;
  };
}

/**
 * O React guarda as props de cada elemento hidratado numa chave interna `__reactProps$…`, incluindo nos elementos
 * de Server Components. O `<body>` hidrata antes do conteúdo dentro de Suspense, por isso exige-se a chave no
 * `<body>` e em todos os controlos, e que já não exista o ecrã de espera (`.page-loading`), atrás do qual os
 * controlos ainda nem existem. Se uma versão futura do React mudar o nome da chave, este passo esgota o tempo e
 * os testes falham logo, em vez de ficarem instáveis.
 */
async function waitForReactHydration(page: Page) {
  await page.waitForFunction((controlsSelector) => {
    function isHydrated(element: Element) {
      return Object.keys(element).some((key) => key.startsWith("__reactProps$"));
    }

    if (!isHydrated(document.body) || document.querySelector(".page-loading")) return false;
    return Array.from(document.querySelectorAll(controlsSelector)).every(isHydrated);
  }, HYDRATABLE_CONTROLS);
}

export { expect } from "@playwright/test";
