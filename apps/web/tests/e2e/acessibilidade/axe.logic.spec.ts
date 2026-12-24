import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/test";
import { planJourneyToOceanario } from "../helpers/journey";
import { mapTrains } from "../helpers/map";
import { waitForStableRender } from "../helpers/visual";

const MARQUES_DE_POMBAL_PATH = "/lisboa/estacoes/marques-de-pombal";
const WCAG_AA_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
// O tema muda com o ecrã para cobrir os dois sem duplicar o número de testes.
const SCREENS = [
  { name: "desktop, tema claro", viewport: { width: 1280, height: 800 }, colorScheme: "light" },
  { name: "mobile, tema escuro", viewport: { width: 390, height: 844 }, colorScheme: "dark" },
] as const;

interface KnownViolation {
  problem: string;
  rule: string;
  /** Parte do seletor que o axe indica para o elemento. */
  target: string;
  path: string;
}

/** Falhas conhecidas, ignoradas só nestes elementos. Cada uma tem um `test.fail` que avisa quando for corrigida. */
const KNOWN_VIOLATIONS: KnownViolation[] = [
  {
    // O SVG tem role="img", que esconde dos leitores de ecrã as estações e os comboios. Issue #140.
    problem: "o mapa esconde as estações e os comboios dos leitores de ecrã",
    rule: "nested-interactive",
    target: ".network-map__svg",
    path: "/lisboa/mapa",
  },
  {
    // O aria-label está num <p>, que não o aceita, por isso as linhas podem não ser lidas. Issue #141.
    problem: "as linhas da estação podem não ser lidas",
    rule: "aria-prohibited-attr",
    target: ".selected-lines",
    path: MARQUES_DE_POMBAL_PATH,
  },
  {
    // O nome acessível não contém o texto visível, o que impede o controlo por voz. Issue #142.
    problem: "o link para mudar de rede não responde ao texto visível no controlo por voz",
    rule: "label-content-name-mismatch",
    target: ".network-switch",
    path: "/lisboa",
  },
];

interface Screen {
  name: string;
  open: (page: Page) => Promise<void>;
}

function route(path: string): Screen {
  return { name: path, open: async (page) => { await page.goto(path); } };
}

async function openStation(page: Page) {
  await page.goto(MARQUES_DE_POMBAL_PATH);
  await expect(page.getByRole("link", { name: "Seguir comboio" }).first()).toBeVisible();
}

const APP_SCREENS: Screen[] = [
  ...["/", "/lisboa", "/porto", "/porto/estacoes/trindade", "/porto/linhas", "/porto/mapa", "/porto/viagem"].map(route),
  ...["/lisboa/sobre", "/lisboa/definicoes", "/privacidade", "/termos", "/lisboa/nao-existe"].map(route),
  { name: "estação com tempos reais", open: openStation },
  {
    name: "acessibilidade da estação",
    open: async (page) => {
      await openStation(page);
      await page.getByRole("tab", { name: "Acessibilidade" }).click();
    },
  },
  {
    name: "pop-up de guardar estação",
    open: async (page) => {
      await openStation(page);
      await page.locator(".results").getByRole("button", { name: "Guardar estação" }).click();
      await expect(page.getByRole("dialog", { name: "Guardar estação" })).toBeVisible();
    },
  },
  {
    name: "estado das linhas",
    open: async (page) => {
      await page.goto("/lisboa/linhas");
      await expect(page.locator("article.status-card").first()).toContainText("Operacional");
    },
  },
  {
    name: "mapa com comboios",
    open: async (page) => {
      await page.goto("/lisboa/mapa");
      await expect(mapTrains(page).first()).toBeVisible();
    },
  },
  {
    name: "viagem com transbordo",
    open: async (page) => {
      await planJourneyToOceanario(page);
      await expect(page.locator(".journey-leg")).toHaveCount(2);
    },
  },
];

async function findViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_AA_TAGS).analyze();
  return violations.flatMap(({ id, help, nodes }) => (
    nodes.map((node) => ({ rule: id, help, target: node.target.join(" ") }))
  ));
}

function isKnownViolation(violation: { rule: string; target: string }) {
  return KNOWN_VIOLATIONS.some(({ rule, target }) => violation.rule === rule && violation.target.includes(target));
}

/** A meio de uma transição de cor, o axe mede um contraste que não existe no aspeto final. */
async function waitForAnimationsToFinish(page: Page) {
  await page.waitForFunction(() => document.getAnimations().every((animation) => (
    animation.playState !== "running" || animation.effect?.getComputedTiming().endTime === Infinity
  )));
}

async function expectNoNewViolations(page: Page) {
  await waitForStableRender(page);
  await waitForAnimationsToFinish(page);
  const newViolations = (await findViolations(page)).filter((violation) => !isKnownViolation(violation));
  expect(newViolations).toEqual([]);
}

for (const { name, viewport, colorScheme } of SCREENS) {
  test.describe(`acessibilidade automática (${name})`, () => {
    test.use({ viewport, colorScheme });

    for (const screen of APP_SCREENS) {
      test(`${screen.name} cumpre as regras WCAG AA do axe`, async ({ page }) => {
        await screen.open(page);
        await expectNoNewViolations(page);
      });
    }

    test.describe("com o mapa do Google", () => {
      // O axe entra em todos os iframes; no do Google Maps, bloqueado nos testes, o browser recusa-lhe o acesso.
      test.use({ allowedPageError: /Failed to read the 'sessionStorage' property from 'Window'/ });

      test("localização da estação cumpre as regras WCAG AA do axe", async ({ page }) => {
        await openStation(page);
        await page.getByRole("tab", { name: "Localização" }).click();
        await expectNoNewViolations(page);
      });
    });
  });
}

test.describe("acessibilidade automática (falhas conhecidas)", () => {
  for (const { problem, rule, target, path } of KNOWN_VIOLATIONS) {
    test(problem, async ({ page }) => {
      await page.goto(path);
      await expect(page.locator(target).filter({ visible: true }).first()).toBeVisible();
      const violations = await findViolations(page);

      // Quando a interface for corrigida, este teste passa e o Playwright avisa para o remover da lista.
      test.fail();
      expect(violations.filter((violation) => violation.rule === rule && violation.target.includes(target))).toEqual([]);
    });
  }
});
