import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import {
  EMPTY_SERVICE_STATUS_RESPONSE,
  mockApiFailure,
  mockInterruptedLines,
  mockNearbyTrains,
  mockServiceStatus,
} from "../fixtures/api-mocks";
import { defaultFavoriteGroup, lisbonFavoriteGroups, seedLocalStorage } from "../fixtures/storage";
import { expect, test } from "../fixtures/test";
import {
  lineNotificationFailure,
  openLinesWithActiveNotifications,
  openWithLostNotifications,
} from "../helpers/web-push";
import { mapTrains, openMap3D, openTrainDetailsWithKeyboard, stationDetails, trainDetails } from "../helpers/map";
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
const KNOWN_VIOLATIONS: KnownViolation[] = [];

/**
 * Estações e comboios do mapa. O WCAG 2.5.8 abre exceção aos marcadores de um mapa: a posição de cada um é
 * essencial e, ao ver a rede toda, os alvos vizinhos tocam-se. Os botões têm 44 px e aproximar afasta-os.
 */
const MAP_MARKER_TARGET = /^(button\[aria-label="Estação |\.map-marker)/;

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
  ...["/", "/lisboa", "/porto", "/porto/estacoes/trindade", "/porto/linhas", "/porto/mapa", "/porto/viagem", "/lisboa/viagem"].map(route),
  ...["/lisboa/sobre", "/lisboa/definicoes", "/privacidade", "/termos", "/lisboa/nao-existe"].map(route),
  { name: "estação com tempos reais", open: openStation },
  {
    name: "estação à espera dos tempos",
    open: async (page) => {
      await page.route("**/api/waiting/*", () => {});
      await page.goto(MARQUES_DE_POMBAL_PATH);
      await expect(page.locator(".waiting-message")).toHaveCSS("opacity", "1");
    },
  },
  {
    name: "favoritos à espera dos tempos",
    open: async (page) => {
      await page.route("**/api/waiting/*", () => {});
      await seedLocalStorage(page, lisbonFavoriteGroups([defaultFavoriteGroup(["MP", "OR"])]));
      await page.goto("/lisboa");
      await expect(page.locator(".waiting-mini-track").first()).toHaveCSS("opacity", "1");
    },
  },
  {
    name: "viagem com os passos do Claude",
    open: async (page) => {
      await page.goto("/lisboa/viagem");
      await page.getByRole("tab", { name: "Claude" }).click();
    },
  },
  {
    name: "favoritos com tempos próximos",
    open: async (page) => {
      await mockNearbyTrains(page);
      await seedLocalStorage(page, lisbonFavoriteGroups([defaultFavoriteGroup(["MP"])]));
      await page.goto("/lisboa");
      await expect(page.getByLabel("Tempos em tempo real")).toContainText("4m 00s");
    },
  },
  {
    name: "diálogo de editar grupo",
    open: async (page) => {
      await seedLocalStorage(page, lisbonFavoriteGroups([
        defaultFavoriteGroup(["MP"]),
        { id: "trabalho", name: "Trabalho", stationCodes: ["MP"], icon: "work", color: "petrol" },
      ]));
      await page.goto("/lisboa");
      await page.getByRole("button", { name: "Editar grupo Trabalho" }).click();
      await expect(page.getByRole("dialog", { name: "Editar grupo" })).toBeVisible();
    },
  },
  {
    name: "estação com aviso de perturbação",
    open: async (page) => {
      await mockInterruptedLines(page, ["amarela"]);
      await page.goto("/lisboa/estacoes/cidade-universitaria");
      await expect(page.locator(".results .line-disruption-warning")).toBeVisible();
    },
  },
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
    name: "estado das linhas sem histórico de interrupções",
    open: async (page) => {
      await mockApiFailure(page, "interruptions");
      await page.goto("/lisboa/linhas");
      await expect(page.getByText("Histórico indisponível").first()).toBeVisible();
    },
  },
  {
    name: "estado das linhas por atualizar",
    open: async (page) => {
      await page.goto("/lisboa/linhas");
      await expect(page.locator("article.status-card").first()).toContainText("Operacional");
      await mockApiFailure(page, "status");
      await page.getByRole("button", { name: "Atualizar", exact: true }).click();
      await expect(page.getByText("Não foi possível atualizar. Este é o último estado conhecido.")).toBeVisible();
    },
  },
  {
    name: "estado das linhas com a falha dos alertas de uma linha",
    open: async (page) => {
      await openLinesWithActiveNotifications(page);
      await mockApiFailure(page, "webNotifications");
      await page.getByRole("button", { name: "Desativar alertas da Linha Azul" }).click();
      await expect(lineNotificationFailure(page, "Azul")).toBeVisible();
    },
  },
  {
    name: "aviso de notificações desativadas",
    open: (page) => openWithLostNotifications(page, "/lisboa/sobre", { permission: "granted" }),
  },
  {
    name: "aviso de notificações desativadas com a permissão bloqueada",
    open: (page) => openWithLostNotifications(page, "/lisboa/sobre", { permission: "denied" }),
  },
  {
    name: "mapa com comboios",
    open: async (page) => {
      await openMap3D(page);
      await expect(mapTrains(page).first()).toBeVisible();
    },
  },
  {
    name: "fontes de dados com histórico",
    open: async (page) => {
      await page.goto("/status");
      await expect(page.getByRole("heading", { name: "Fontes de dados com problemas" })).toBeVisible();
    },
  },
  {
    name: "fontes de dados com erro",
    open: async (page) => {
      await mockApiFailure(page, "serviceStatus");
      await page.goto("/status");
      await expect(page.getByText("Não foi possível consultar o estado das fontes de dados.")).toBeVisible();
    },
  },
  {
    name: "fontes de dados sem histórico",
    open: async (page) => {
      await mockServiceStatus(page, EMPTY_SERVICE_STATUS_RESPONSE);
      await page.goto("/status");
      await expect(page.getByRole("heading", { name: "Sem dados de uma ou mais fontes" })).toBeVisible();
    },
  },
  {
    name: "mapa com o cartão da estação",
    open: async (page) => {
      await openMap3D(page);
      await page.getByRole("button", { name: "Estação Marquês de Pombal", exact: true }).focus();
      await page.keyboard.press("Enter");
      await expect(stationDetails(page, "Marquês de Pombal")).toContainText("1m 29s");
    },
  },
  {
    name: "mapa com o cartão do comboio",
    open: async (page) => {
      await openMap3D(page);
      await openTrainDetailsWithKeyboard(page);
      await expect(trainDetails(page)).toBeVisible();
    },
  },
  {
    name: "mapa com o aviso de comboio indisponível",
    open: async (page) => {
      await openMap3D(page, "/lisboa/mapa?comboio=Amarela%7Ctoward-start%7COD%7C9Z&estacao=MP");
      await expect(page.getByRole("button", { name: "Dispensar aviso" })).toBeVisible();
    },
  },
  {
    name: "mapa com uma linha interrompida",
    open: async (page) => {
      await mockInterruptedLines(page, ["verde"]);
      await openMap3D(page);
      await expect(page.locator(".network-map__line-notices")).toBeVisible();
    },
  },
  {
    name: "página sem ligação à internet",
    open: async (page) => {
      await page.goto("/");
      // Sem `goto`, que espera pela hidratação do React: esta página não o usa.
      await page.evaluate(() => { window.location.href = "/offline.html"; });
      await expect(page.getByRole("heading", { name: "Sem ligação à internet" })).toBeVisible();
    },
  },
];

async function findViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG_AA_TAGS).analyze();
  return violations.flatMap(({ id, help, nodes }) => (
    nodes.map((node) => ({ rule: id, help, target: node.target.join(" ") }))
  ));
}

function isMapMarkerSpacing(violation: { rule: string; target: string }, path: string) {
  return path === "/lisboa/mapa" && violation.rule === "target-size" && MAP_MARKER_TARGET.test(violation.target);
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
  const { pathname } = new URL(page.url());
  const newViolations = (await findViolations(page)).filter(
    (violation) => !isKnownViolation(violation) && !isMapMarkerSpacing(violation, pathname),
  );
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
