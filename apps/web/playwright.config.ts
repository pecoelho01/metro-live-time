import { defineConfig, devices, type Project } from "@playwright/test";

const E2E_PORT = 3100;
const E2E_BASE_URL = `http://127.0.0.1:${E2E_PORT}`;

// O sufixo do ficheiro decide em que dispositivos o teste corre (ver tests/e2e/README.md).
const INTERACTION_SPECS = /\.interaction\.spec\.ts$/;
const VISUAL_SPECS = /\.visual\.spec\.ts$/;
const INTERACTION_AND_VISUAL_SPECS = /\.(interaction|visual)\.spec\.ts$/;
const LOGIC_SPECS = /\.logic\.spec\.ts$/;
const PERF_SPECS = /\.perf\.spec\.ts$/;
// Testes com capturas de ecrã (tag @captura): só em `desktop` e `mobile`, para manter poucas capturas de referência.
const SCREENSHOT_TESTS = /@captura/;

const DESKTOP_VIEWPORT = { width: 1280, height: 800 };
// O mapa 3D precisa de WebGL. Sem GPU, como nos runners do CI, o Chromium só o dá por software com esta opção.
const CHROMIUM_WEBGL = { launchOptions: { args: ["--enable-unsafe-swiftshader"] } };

/**
 * No CI, a fluidez corre num job próprio (`E2E_SUITE=perf`) e os restantes testes noutro (`E2E_SUITE=functional`),
 * para as medições não competirem por CPU com outros testes. Só com `functional`, a interação em `desktop-safari`,
 * `mobile-android` e `ipad` fica reduzida aos testes @todos-dispositivos; `functional-all-devices` (run noturno)
 * corre-a toda. Sem a variável, correm todos os projetos e todos os testes.
 */
type E2eSuite = "functional" | "functional-all-devices" | "perf";
const PERF_PROJECT_PREFIX = "perf-";
// Os runners Linux do GitHub para repositórios públicos têm 4 vCPUs.
const CI_FUNCTIONAL_WORKERS = 4;
const E2E_SUITE = parseE2eSuite(process.env.E2E_SUITE);
// O Playwright compara o grep com "projeto ficheiro título tags", por isso a expressão só exclui testes de
// interação sem a tag @todos-dispositivos; os visuais do iPad não são afetados.
const INTERACTION_TESTS_WITHOUT_ALL_DEVICES_TAG = /\.interaction\.spec\.ts(?!.*@todos-dispositivos)/;
const COMPLEMENTARY_DEVICE_EXCLUSIONS = E2E_SUITE === "functional" ? [INTERACTION_TESTS_WITHOUT_ALL_DEVICES_TAG] : [];

const ALL_PROJECTS: Project[] = [
  {
    name: "logic",
    testMatch: LOGIC_SPECS,
    use: { ...devices["Desktop Chrome"], viewport: DESKTOP_VIEWPORT, ...CHROMIUM_WEBGL },
  },
  {
    name: "desktop",
    testMatch: INTERACTION_AND_VISUAL_SPECS,
    use: { ...devices["Desktop Chrome"], viewport: DESKTOP_VIEWPORT, ...CHROMIUM_WEBGL },
  },
  {
    // Complemento em WebKit para apanhar diferenças do Safari no Mac.
    name: "desktop-safari",
    testMatch: INTERACTION_SPECS,
    grepInvert: COMPLEMENTARY_DEVICE_EXCLUSIONS,
    use: { ...devices["Desktop Safari"], viewport: DESKTOP_VIEWPORT },
  },
  {
    name: "mobile",
    testMatch: INTERACTION_AND_VISUAL_SPECS,
    use: { ...devices["iPhone 13"] },
  },
  {
    // Largura mínima suportada (320 px): só as verificações de layout, a interação é igual à do mobile.
    name: "mobile-small",
    testMatch: VISUAL_SPECS,
    grepInvert: SCREENSHOT_TESTS,
    use: { ...devices["iPhone SE"] },
  },
  {
    // Complemento em Chromium para apanhar diferenças entre motores no toque.
    name: "mobile-android",
    testMatch: INTERACTION_SPECS,
    grepInvert: COMPLEMENTARY_DEVICE_EXCLUSIONS,
    use: { ...devices["Pixel 7"], ...CHROMIUM_WEBGL },
  },
  {
    name: "ipad",
    testMatch: INTERACTION_AND_VISUAL_SPECS,
    grepInvert: [SCREENSHOT_TESTS, ...COMPLEMENTARY_DEVICE_EXCLUSIONS],
    use: { ...devices["iPad Mini"] },
  },
  {
    name: "perf-desktop",
    testMatch: PERF_SPECS,
    use: { ...devices["Desktop Chrome"], viewport: DESKTOP_VIEWPORT, ...CHROMIUM_WEBGL },
  },
  {
    // A limitação de CPU e rede usa o CDP, que só existe em Chromium.
    name: "perf-mobile",
    testMatch: PERF_SPECS,
    use: { ...devices["Pixel 7"], ...CHROMIUM_WEBGL },
  },
];

function parseE2eSuite(value: string | undefined): E2eSuite | null {
  if (!value) return null;
  if (value === "functional" || value === "functional-all-devices" || value === "perf") return value;
  throw new Error(`E2E_SUITE inválido: "${value}". Usar "functional", "functional-all-devices" ou "perf".`);
}

function isInSelectedSuite(project: Project) {
  if (!E2E_SUITE) return true;

  const isPerfProject = project.name?.startsWith(PERF_PROJECT_PREFIX) ?? false;
  return E2E_SUITE === "perf" ? isPerfProject : !isPerfProject;
}

function workerCount() {
  if (E2E_SUITE === "perf") return 1;
  return process.env.CI ? CI_FUNCTIONAL_WORKERS : undefined;
}

/**
 * Gravar o trace de todos os testes atrasa cada um deles. Nos PRs há uma segunda tentativa, por isso só essa é gravada.
 * O run noturno não tem retries e a fluidez mede com os limites atuais: ambos continuam a gravar todas as tentativas.
 */
function traceMode() {
  return process.env.CI && E2E_SUITE === "functional" ? "on-first-retry" : "retain-on-failure";
}

export default defineConfig({
  testDir: "./tests/e2e",
  outputDir: "./test-results/e2e",
  // As capturas de referência são geradas em Linux (imagem oficial do Playwright) e não dependem do SO local.
  snapshotPathTemplate: "{testDir}/{testFileDir}/__screenshots__/{testFileName}/{projectName}/{arg}{ext}",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: workerCount(),
  reporter: process.env.CI
    ? [["github"], ["html", { open: "never", outputFolder: "playwright-report" }]]
    : [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]],
  expect: {
    toHaveScreenshot: { animations: "disabled", caret: "hide", maxDiffPixelRatio: 0.01 },
  },
  use: {
    baseURL: E2E_BASE_URL,
    locale: "pt-PT",
    timezoneId: "Europe/Lisbon",
    // O service worker interceta pedidos e impediria os mocks de page.route.
    serviceWorkers: "block",
    trace: traceMode(),
    screenshot: "only-on-failure",
  },
  projects: ALL_PROJECTS.filter(isInSelectedSuite),
  webServer: {
    command: `pnpm exec next start --hostname 127.0.0.1 --port ${E2E_PORT}`,
    url: E2E_BASE_URL,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
