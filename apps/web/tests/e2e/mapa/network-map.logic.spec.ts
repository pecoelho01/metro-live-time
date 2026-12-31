import type { Page } from "@playwright/test";
import { getNetworkById } from "@/app/lib/metro/config";
import { averageHeadwaySeconds } from "@/app/lib/metro/timetable";
import {
  CLOSED_WAITING_RESPONSE,
  EMPTY_WAITING_RESPONSE,
  MAP_STYLES_URL,
  mockApiFailure,
  mockCrossingTrains,
  mockDenseNetwork,
  mockInterruptedLines,
  mockLineStatuses,
  mockMapStyleFailure,
  mockMissingTrain,
  mockMovingTrains,
  NETWORK_WAITING_RESPONSE,
  restoreWaitingTimes,
} from "../fixtures/api-mocks";
import { expect, SERVICE_HOURS_INSTANT, test } from "../fixtures/test";
import { expectNoOverlap } from "../helpers/layout";
import {
  countMapPixels,
  delayWorkerMessages,
  diagramStationHitArea,
  diagramTrains,
  disableWebGL,
  distance,
  elementCenter,
  mapScrollPosition,
  mapTrains,
  openDiagram,
  openMap3D,
  openTrainDetailsWithKeyboard,
  stationButton,
  stationDetails,
  trainDetails,
  waitForCameraToStop,
  waitForMap3D,
} from "../helpers/map";

const FOLLOWED_TRAIN_PATH = "/lisboa/mapa?comboio=Amarela%7Ctoward-start%7COD%7C1A&estacao=MP";
const ONE_MINUTE_MS = 60_000;
/** Um comboio que não está nas respostas. */
const MISSING_TRAIN_PATH = "/lisboa/mapa?comboio=Amarela%7Ctoward-start%7COD%7C9Z&estacao=MP";
const SHORT_SCREEN = { width: 844, height: 390 };
// A centragem numa estação não é exata: o mapa está inclinado e o alvo tem 44 px.
const CENTERING_TOLERANCE_PX = 30;
/** Larguras de tablet logo acima do breakpoint de 760 px, com o resumo aberto ao abrir a página. */
const TABLET_WIDTHS_PX = [761, 768, 820, 860];
const TABLET_HEIGHT_PX = 1024;
const SMALLEST_SCREEN = { width: 320, height: 568 };
const NIGHT_INSTANT = new Date("2026-01-15T03:00:00Z");
/** A viagem de regresso prevista para o comboio 014A, que segue agora para Santa Apolónia. */
const RETURN_TRIP_PATH = "/lisboa/mapa?comboio=Azul%7Ctoward-start%7CRB%7C014A";
const REFRESH_MS = 10_000;
/** O primeiro comboio Amarela para Odivelas, que o teclado abre. */
const KEYBOARD_TRAIN_VEHICLE_ID = "1A";
const STALE_TRAIN_NOTICE = "Sem dados recentes deste comboio.";
const LOST_TRAIN_NOTICE = "O comboio que seguia deixou de ter dados.";

test.describe("mapa da rede (dados)", () => {
  test("resume os comboios e os elevadores da rede", async ({ page }) => {
    await page.goto("/lisboa/mapa");

    const dashboard = page.getByRole("region", { name: "Resumo operacional" });
    await expect(dashboard.locator(".map-live-metric")).toContainText("12comboios");
    await expect(dashboard.locator(".map-elevator-metric")).toContainText("4/5");
    await expect(dashboard.locator(".map-elevator-metric")).toContainText("80%");
    await expect(dashboard).toContainText("Atualizado às 12:00");
  });

  // Os valores esperados vêm da tabela, para o teste não mudar quando o Metro publica um horário novo.
  const lisbon = getNetworkById("lisbon");
  const noonFrequencies = lisbon.statusLines.map((line) => (
    `${Math.round(averageHeadwaySeconds(lisbon.timetable!, line, SERVICE_HOURS_INSTANT)! / 60)} min`
  ));
  for (const { when, instant, frequencies } of [
    { when: "ao meio-dia de um dia útil", instant: SERVICE_HOURS_INSTANT, frequencies: noonFrequencies },
    { when: "com o metro fechado", instant: NIGHT_INSTANT, frequencies: ["–", "–", "–", "–"] },
  ]) {
    test(`mostra a frequência prevista no horário ${when}`, async ({ page }) => {
      await page.clock.setFixedTime(instant);

      await page.goto("/lisboa/mapa");
      // Num ecrã pequeno, o resumo começa fechado.
      const summary = page.getByRole("region", { name: "Resumo operacional" });
      const toggle = summary.getByRole("button", { name: /comboios/ });
      if (await toggle.getAttribute("aria-expanded") === "false") await toggle.click();

      await expect(summary.locator(".map-frequency-pill strong")).toHaveText(frequencies);
    });
  }

  for (const width of TABLET_WIDTHS_PX) {
    test(`mostra as frequências das linhas sem sobreposição a ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: TABLET_HEIGHT_PX });
      await page.goto("/lisboa/mapa");

      await expectFrequenciesToFit(page);
    });
  }

  test(`mostra as frequências das linhas sem sobreposição a ${SMALLEST_SCREEN.width} px`, async ({ page }) => {
    await page.setViewportSize(SMALLEST_SCREEN);
    await page.goto("/lisboa/mapa");

    await page.getByRole("region", { name: "Resumo operacional" }).getByRole("button", { name: /comboios/ }).click();

    await expectFrequenciesToFit(page);
  });

  test("com a rede cheia, conta cada comboio uma só vez", async ({ page }) => {
    await mockDenseNetwork(page);
    await openMap3D(page);

    await expect(page.locator(".map-live-metric")).toContainText("43comboios");
    await expect(mapTrains(page)).toHaveCount(43);
  });

  test("um link para a viagem de regresso segue o mesmo comboio na viagem atual", async ({ page }) => {
    await mockDenseNetwork(page);

    await page.goto(RETURN_TRIP_PATH);

    await expect(trainDetails(page)).toContainText("Santa Apolónia");
    await expect(page.locator(".network-map__filters").getByRole("button", { name: "Azul" }))
      .toHaveAttribute("aria-pressed", "true");
  });

  test("expõe as estações e os comboios num grupo com nome", async ({ page }) => {
    await openMap3D(page);

    const map = page.getByRole("group", { name: "Mapa do metro em tempo real" });
    await expect(map.getByRole("button", { name: "Estação Alameda" })).toBeVisible();
    await expect(map.getByRole("button", { name: "Amarela, sentido Odivelas" }).first()).toBeVisible();
  });

  test("segue o comboio indicado no endereço e filtra a sua linha", async ({ page }) => {
    await page.goto(FOLLOWED_TRAIN_PATH);

    await expect(trainDetails(page)).toContainText("Odivelas");
    await expect(page.locator(".network-map__filters").getByRole("button", { name: "Amarela" }))
      .toHaveAttribute("aria-pressed", "true");
  });

  test("não reabre o comboio seguido nem repõe o filtro depois de o utilizador o fechar", async ({ page }) => {
    await page.clock.install({ time: SERVICE_HOURS_INSTANT });
    await page.goto(FOLLOWED_TRAIN_PATH);
    await expect(trainDetails(page)).toBeVisible();
    await waitForMap3D(page);

    await page.getByRole("button", { name: "Fechar detalhes" }).click();
    const allLinesFilter = page.locator(".network-map__filters").getByRole("button", { name: "Todas" });
    await allLinesFilter.click();
    // A câmara está junto ao comboio que seguiu: voltar à rede para a estação ficar no ecrã.
    await page.getByRole("button", { name: "Centrar a rede" }).click();
    await stationButton(page, "Alameda").click();
    await expect(stationDetails(page, "Alameda")).toBeVisible();

    const dashboard = page.getByRole("region", { name: "Resumo operacional" });
    // `fastForward` e não `runFor`, que desenharia todos os fotogramas do mapa 3D durante um minuto.
    await page.clock.fastForward(ONE_MINUTE_MS);
    await expect(dashboard).toContainText("Atualizado às 12:01");

    await expect(trainDetails(page)).toBeHidden();
    await expect(stationDetails(page, "Alameda")).toBeVisible();
    await expect(allLinesFilter).toHaveAttribute("aria-pressed", "true");
  });

  test("centra o mapa na estação indicada no endereço", async ({ page }) => {
    await openMap3D(page, "/lisboa/mapa?estacao=AM");

    const viewport = page.viewportSize() ?? { width: 0, height: 0 };
    const center = await elementCenter(stationButton(page, "Alameda"));

    expect(Math.abs(center.x - viewport.width / 2)).toBeLessThan(CENTERING_TOLERANCE_PX);
    expect(Math.abs(center.y - viewport.height / 2)).toBeLessThan(CENTERING_TOLERANCE_PX);
  });

  test("avisa quando os comboios em tempo real não estão disponíveis", async ({ page }) => {
    await mockApiFailure(page, "waiting");

    await page.goto("/lisboa/mapa");

    await expect(page.getByText("Não foi possível carregar os comboios em tempo real.")).toBeVisible();
    await expect(page.getByText("Não foi possível atualizar")).toBeVisible();
    await expect(page.locator(".map-live-metric")).toHaveText("–comboios");
    await expect(page.locator(".map-live-dot")).toHaveClass(/map-live-dot--off/);
  });

  test("quando o tempo real deixa de responder, diz de quando são os dados e recupera", async ({ page }) => {
    await page.clock.install({ time: SERVICE_HOURS_INSTANT });
    await openMap3D(page);
    const dashboard = page.getByRole("region", { name: "Resumo operacional" });
    const dot = page.locator(".map-live-dot");
    await expect(dashboard).toContainText("Atualizado às 12:00");
    await expect(dot).not.toHaveClass(/map-live-dot--off/);

    await mockApiFailure(page, "waiting");
    await page.clock.fastForward(ONE_MINUTE_MS);

    await expect(page.getByRole("status").filter({ hasText: "Sem tempo real" }))
      .toHaveText("Sem tempo real. Dados das 12:00, com posições estimadas.");
    await expect(dashboard).toContainText("Dados das 12:00");
    await expect(dashboard.locator(".map-live-metric")).toContainText("12comboios");
    await expect(dot).toHaveClass(/map-live-dot--off/);

    await page.unroute("**/api/waiting/*");
    await mockDenseNetwork(page);
    await page.clock.fastForward(ONE_MINUTE_MS);

    await expect(dashboard).toContainText("Atualizado às 12:02");
    await expect(dot).not.toHaveClass(/map-live-dot--off/);
  });

  for (const { when, instant, message } of [
    { when: "ao meio-dia", instant: SERVICE_HOURS_INSTANT, message: "Sem comboios de momento." },
    { when: "de madrugada", instant: NIGHT_INSTANT, message: "Metro encerrado." },
  ]) {
    test(`sem comboios na resposta ${when}, mostra "${message}"`, async ({ page }) => {
      await page.clock.setFixedTime(instant);
      await page.route("**/api/waiting/*", (route) => route.fulfill({ json: EMPTY_WAITING_RESPONSE }));

      await page.goto("/lisboa/mapa");

      await expect(page.getByText(message)).toBeVisible();
      await expect(page.locator(".map-live-metric")).toHaveText("0comboios");
      await expect(page.locator(".map-live-dot")).toHaveClass(/map-live-dot--off/);
    });
  }

  test("com a circulação encerrada ao meio-dia, diz que o metro está fechado e não mostra comboios", async ({ page }) => {
    await page.route("**/api/waiting/*", (route) => route.fulfill({ json: CLOSED_WAITING_RESPONSE }));

    await page.goto("/lisboa/mapa");

    await expect(page.getByText("Metro encerrado.")).toBeVisible();
    const dashboard = page.getByRole("region", { name: "Resumo operacional" });
    await expect(dashboard.locator(".map-live-metric")).toContainText("0comboios");
  });

  test("o aviso de falha não impede de tocar nas estações que tapa num ecrã pequeno", async ({ page }) => {
    await mockApiFailure(page, "waiting");
    await page.setViewportSize(SMALLEST_SCREEN);
    await openMap3D(page);
    const station = await elementCenter(stationButton(page, "Odivelas"));
    const notice = await page.locator(".network-map__status").boundingBox();
    expect(station.x, "a estação está por baixo do aviso").toBeGreaterThan(notice!.x);
    expect(station.x, "a estação está por baixo do aviso").toBeLessThan(notice!.x + notice!.width);
    expect(station.y, "a estação está por baixo do aviso").toBeGreaterThan(notice!.y);
    expect(station.y, "a estação está por baixo do aviso").toBeLessThan(notice!.y + notice!.height);

    await page.mouse.click(station.x, station.y);

    await expect(stationDetails(page, "Odivelas")).toBeVisible();
  });

  test("avisa quando a estatística dos elevadores falha", async ({ page }) => {
    await mockApiFailure(page, "elevators");

    await page.goto("/lisboa/mapa");

    await expect(page.locator(".map-dashboard-card--elevators")).toContainText("Estado indisponível");
  });

  test("o cartão da estação mostra os mesmos tempos que a página da estação", async ({ page }) => {
    await openMap3D(page);
    await stationButton(page, "Marquês de Pombal").focus();
    await page.keyboard.press("Enter");

    const details = stationDetails(page, "Marquês de Pombal");
    await expect(details).toContainText("Odivelas1m 29sdepois 6m 29s");
    await expect(details.getByText("Estimado", { exact: true })).toHaveCount(0);

    await details.getByRole("link", { name: "Ver tempos de espera" }).click();
    await expect(page).toHaveURL(/marques-de-pombal$/);
    await expect(page.locator(".results")).toContainText("1m 29s");
    await expect(page.locator(".results")).toContainText("6m 29s");
  });

  test("o cartão da estação assinala dados antigos quando o tempo real falha", async ({ page }) => {
    await page.clock.install({ time: SERVICE_HOURS_INSTANT });
    await openMap3D(page);
    await stationButton(page, "Marquês de Pombal").focus();
    await page.keyboard.press("Enter");
    const details = stationDetails(page, "Marquês de Pombal");
    await expect(details).toContainText("1m 2");

    await mockApiFailure(page, "waiting");
    await page.clock.fastForward(ONE_MINUTE_MS);

    await expect(details).toContainText("Sem tempo real. Tempos calculados com os dados das 12:00.");
  });

  test("sem tempo real, o cartão da estação mostra só estimativas", async ({ page }) => {
    await mockApiFailure(page, "waiting");
    await openMap3D(page);

    await stationButton(page, "Marquês de Pombal").focus();
    await page.keyboard.press("Enter");

    const details = stationDetails(page, "Marquês de Pombal");
    await expect(details).toContainText("Sem tempo real. Tempos estimados pelo horário.");
    await expect(details.getByText("Estimado", { exact: true })).toHaveCount(4);
  });

  test("de madrugada, o cartão da estação diz que o metro está encerrado", async ({ page }) => {
    await page.clock.setFixedTime(NIGHT_INSTANT);
    await page.route("**/api/waiting/*", (route) => route.fulfill({ json: EMPTY_WAITING_RESPONSE }));
    await openMap3D(page);

    await stationButton(page, "Marquês de Pombal").focus();
    await page.keyboard.press("Enter");

    await expect(stationDetails(page, "Marquês de Pombal")).toContainText("Metro encerrado.");
  });

  test("com a circulação encerrada ao meio-dia, o cartão da estação também diz que o metro está encerrado", async ({ page }) => {
    await page.route("**/api/waiting/*", (route) => route.fulfill({ json: CLOSED_WAITING_RESPONSE }));
    await openMap3D(page);

    await stationButton(page, "Marquês de Pombal").focus();
    await page.keyboard.press("Enter");

    const details = stationDetails(page, "Marquês de Pombal");
    await expect(details).toContainText("Metro encerrado.");
    await expect(details).not.toContainText("Estimado");
  });

  test("uma ligação para um comboio que já não existe avisa e mostra a estação, até dispensar", async ({ page }) => {
    await page.goto(MISSING_TRAIN_PATH);

    const details = stationDetails(page, "Marquês de Pombal");
    const message = "Este comboio já não está disponível. Estes são os próximos tempos em Marquês de Pombal.";
    await expect(details).toContainText("Este comboio já não está disponível.");
    await expect(details).toContainText("Odivelas1m 29s");
    await expect(page.getByRole("status").filter({ hasText: "já não está disponível" })).toHaveText(message);
    await details.getByRole("button", { name: "Dispensar aviso" }).click();

    await expect(details).not.toContainText("já não está disponível");
    await expect(details).toBeVisible();
    await expect(details.getByRole("button", { name: "Fechar detalhes" })).toBeFocused();
  });

  test("sem estação na ligação, o comboio que já não existe tem um cartão próprio", async ({ page }) => {
    await page.goto("/lisboa/mapa?comboio=Amarela%7Ctoward-start%7COD%7C9Z");

    const details = page.getByRole("complementary", { name: "Comboio indisponível" });
    await expect(details).toContainText("Este comboio já não está disponível.");
    await details.getByRole("button", { name: "Fechar detalhes" }).click();
    await expect(details).toBeHidden();
  });

  test("com o tempo real em baixo, uma ligação para um comboio não avisa que ele desapareceu", async ({ page }) => {
    await mockApiFailure(page, "waiting");

    await page.goto(MISSING_TRAIN_PATH);

    await expect(page.getByText("Não foi possível carregar os comboios em tempo real.")).toBeVisible();
    await expect(page.locator(".map-details")).toHaveCount(0);
  });

  test("uma ligação para um comboio segue-o sem enquadrar a linha toda", async ({ page }) => {
    await openMap3D(page, FOLLOWED_TRAIN_PATH);

    await expect(trainDetails(page)).toBeVisible();
    await expect(stationButton(page, "Odivelas")).not.toBeInViewport();
  });

  test("se o comboio da ligação aparecer na resposta seguinte, o aviso dá lugar a ele", async ({ page }) => {
    await page.clock.install({ time: SERVICE_HOURS_INSTANT });
    await page.route("**/api/waiting/*", (route) => route.fulfill({ json: EMPTY_WAITING_RESPONSE }));
    await page.goto(FOLLOWED_TRAIN_PATH);
    await expect(stationDetails(page, "Marquês de Pombal")).toContainText("Este comboio já não está disponível.");

    await page.route("**/api/waiting/*", (route) => route.fulfill({ json: NETWORK_WAITING_RESPONSE }));
    await page.clock.fastForward(ONE_MINUTE_MS);

    await expect(trainDetails(page)).toContainText("Odivelas");
    await expect(page.getByText("Este comboio já não está disponível.")).toHaveCount(0);
  });

  for (const viewport of [SMALLEST_SCREEN, SHORT_SCREEN]) {
    test(`em ${viewport.width} × ${viewport.height}, o cartão da Alameda cabe e tem scroll próprio`, async ({ page }) => {
      await mockDenseNetwork(page);
      await page.setViewportSize(viewport);
      await openMap3D(page);
      await stationButton(page, "Alameda").focus();
      await page.keyboard.press("Enter");
      const details = stationDetails(page, "Alameda");

      await expect(details.getByRole("button", { name: "Fechar detalhes" })).toBeInViewport({ ratio: 1 });
      await expectNoOverlap(details, page.locator(".network-map__filters"));
      await expectNoOverlap(details, page.getByRole("group", { name: "Zoom do mapa" }));
      const body = details.locator(".map-details__body");
      expect(await body.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeLessThanOrEqual(0);
      await body.evaluate((element) => { element.scrollTop = element.scrollHeight; });
      await expect(details.getByRole("link", { name: "Ver tempos de espera" })).toBeInViewport();
    });
  }

  test("no diagrama, os cartões, o filtro e o Escape funcionam como no mapa 3D", async ({ page }) => {
    await openDiagram(page);
    await diagramStationHitArea(page, "Marquês de Pombal").click();
    const details = stationDetails(page, "Marquês de Pombal");
    await expect(details).toContainText("Odivelas1m 29sdepois 6m 29s");
    const scrollBefore = await mapScrollPosition(page);

    await page.locator(".network-map__filters").getByRole("button", { name: "Vermelha" }).click();

    await expect(details).toBeHidden();
    await expect.poll(() => mapScrollPosition(page)).not.toEqual(scrollBefore);
    await expect(stationButton(page, "Aeroporto")).toBeInViewport();

    await diagramStationHitArea(page, "Aeroporto").click();
    await page.keyboard.press("Escape");
    await expect(stationDetails(page, "Aeroporto")).toBeHidden();
  });

  test("explica que o mapa em tempo real não existe no Porto", async ({ page }) => {
    await page.goto("/porto/mapa");

    await expect(page.getByText("O mapa em tempo real está disponível apenas para o Metro de Lisboa.")).toBeVisible();
    await expect(page.locator(".network-map__line-status")).toHaveCount(0);
  });
});

test.describe("mapa da rede (estado das linhas)", () => {
  const STATUS_REFRESH_MS = 30_000;
  const STATUS_TIMEOUT_MS = 10_000;
  const UNKNOWN_STATUS_NOTICE = "Estado das linhas desconhecido Não foi possível consultar o estado atual.";
  const INTERRUPTION_NOTICE = "Circulação interrompida Linha Verde";

  function lineNotices(page: Page) {
    return page.locator(".network-map__line-notices li");
  }

  /** `useInnerText` separa o título do detalhe, que ficam em linhas diferentes. */
  async function expectLineNotices(page: Page, notices: string[]) {
    await expect(lineNotices(page)).toHaveText(notices, { useInnerText: true });
  }

  test("com a circulação normal não mostra avisos", async ({ page }) => {
    const statusResponse = page.waitForResponse("**/api/status");

    await openMap3D(page);
    await statusResponse;

    await expect(page.locator(".network-map__line-status")).toBeAttached();
    await expect(lineNotices(page)).toHaveCount(0);
  });

  for (const { when, statuses, notice } of [
    { when: "com atrasos", statuses: { amarela: "Circulação com atrasos" }, notice: "Circulação com atrasos Linha Amarela" },
    {
      when: "com duas linhas interrompidas",
      statuses: { azul: "Circulação interrompida", verde: "Circulação interrompida" },
      notice: "Circulação interrompida Linhas Azul e Verde",
    },
    { when: "com uma linha sem dados", statuses: { verde: "" }, notice: "Estado desconhecido Linha Verde" },
  ]) {
    test(`${when}, avisa no mapa`, async ({ page }) => {
      await mockLineStatuses(page, statuses);

      await page.goto("/lisboa/mapa");

      await expectLineNotices(page, [notice]);
    });
  }

  test("a interrupção aparece no mapa 3D", async ({ page }) => {
    await mockInterruptedLines(page, ["verde"]);

    await openMap3D(page);

    await expectLineNotices(page, [INTERRUPTION_NOTICE]);
  });

  test("a interrupção aparece no diagrama", async ({ page }) => {
    await mockInterruptedLines(page, ["verde"]);

    await openDiagram(page);

    await expectLineNotices(page, [INTERRUPTION_NOTICE]);
  });

  test("sem resposta da API, diz que o estado é desconhecido", async ({ page }) => {
    await mockApiFailure(page, "status");

    await page.goto("/lisboa/mapa");

    await expectLineNotices(page, [UNKNOWN_STATUS_NOTICE]);
  });

  test("um pedido sem resposta passa a estado desconhecido ao fim de 10 segundos", async ({ page }) => {
    await page.clock.install({ time: SERVICE_HOURS_INSTANT });
    // Sem `fulfill`, o pedido fica sem resposta até a aplicação o cancelar.
    await page.route("**/api/status", () => {});
    const statusRequest = page.waitForRequest("**/api/status");
    await page.goto("/lisboa/mapa");
    await statusRequest;
    await expect(lineNotices(page)).toHaveCount(0);

    await page.clock.fastForward(STATUS_TIMEOUT_MS);

    await expectLineNotices(page, [UNKNOWN_STATUS_NOTICE]);
  });

  test("quando a atualização falha depois de um estado normal, avisa e recupera", async ({ page }) => {
    await page.clock.install({ time: SERVICE_HOURS_INSTANT });
    const statusResponse = page.waitForResponse("**/api/status");
    await openMap3D(page);
    await statusResponse;

    await mockApiFailure(page, "status");
    await page.clock.fastForward(STATUS_REFRESH_MS);
    await expectLineNotices(page, [
      "Estado das linhas por atualizar No último estado conhecido não havia perturbações.",
    ]);

    await mockInterruptedLines(page, []);
    await page.clock.fastForward(STATUS_REFRESH_MS);
    await expect(lineNotices(page)).toHaveCount(0);
  });

  test("quando a atualização falha durante uma interrupção, mantém o último estado conhecido", async ({ page }) => {
    await page.clock.install({ time: SERVICE_HOURS_INSTANT });
    await mockInterruptedLines(page, ["verde"]);
    await openMap3D(page);
    await expectLineNotices(page, [INTERRUPTION_NOTICE]);

    await mockApiFailure(page, "status");
    await page.clock.fastForward(STATUS_REFRESH_MS);

    await expectLineNotices(page, ["Último estado conhecido das linhas", INTERRUPTION_NOTICE]);
  });

  test("o aviso das linhas não impede de tocar nas estações que tapa num ecrã pequeno", async ({ page }) => {
    await mockInterruptedLines(page, ["verde"]);
    await page.setViewportSize(SMALLEST_SCREEN);
    await openMap3D(page);
    const station = await elementCenter(stationButton(page, "Odivelas"));
    const notice = await page.locator(".network-map__line-notices").boundingBox();
    expect(station.x, "a estação está por baixo do aviso").toBeGreaterThan(notice!.x);
    expect(station.x, "a estação está por baixo do aviso").toBeLessThan(notice!.x + notice!.width);
    expect(station.y, "a estação está por baixo do aviso").toBeGreaterThan(notice!.y);
    expect(station.y, "a estação está por baixo do aviso").toBeLessThan(notice!.y + notice!.height);

    await page.mouse.click(station.x, station.y);

    await expect(stationDetails(page, "Odivelas")).toBeVisible();
  });
});

test.describe("mapa da rede (comboio sem dados)", () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.install({ time: SERVICE_HOURS_INSTANT });
    await openMap3D(page);
    await openTrainDetailsWithKeyboard(page);
    await expect(trainDetails(page)).toBeVisible();
  });

  test("uma falta curta mantém os detalhes e o aviso sai quando o comboio volta", async ({ page }) => {
    await mockMissingTrain(page, KEYBOARD_TRAIN_VEHICLE_ID);
    await page.clock.fastForward(REFRESH_MS);
    await expect(trainDetails(page).getByRole("status")).toHaveText(STALE_TRAIN_NOTICE);

    await restoreWaitingTimes(page);
    await page.clock.fastForward(REFRESH_MS);

    await expect(trainDetails(page).getByRole("status")).toBeEmpty();
    await expect(trainDetails(page)).toBeVisible();
  });

  test("uma falta prolongada fecha os detalhes e diz porquê", async ({ page }) => {
    await mockMissingTrain(page, KEYBOARD_TRAIN_VEHICLE_ID);
    await page.clock.fastForward(REFRESH_MS);
    await expect(trainDetails(page).getByRole("status")).toHaveText(STALE_TRAIN_NOTICE);

    // Só conta o tempo entre respostas seguidas: um único salto de 30 s não chegaria para o comboio sair.
    await expect(async () => {
      await page.clock.fastForward(REFRESH_MS);
      await expect(page.getByRole("status").getByText(LOST_TRAIN_NOTICE)).toBeVisible({ timeout: 1_000 });
    }).toPass();

    await expect(trainDetails(page)).toBeHidden();
  });

  test("sem respostas durante 2 minutos, os comboios saem do mapa e o estado explica porquê", async ({ page }) => {
    await mockApiFailure(page, "waiting");
    await page.clock.fastForward(ONE_MINUTE_MS);
    await expect(page.getByRole("status").filter({ hasText: "Sem tempo real" })).toBeVisible();
    await expect(page.locator(".map-live-metric")).toContainText("12comboios");

    await page.clock.fastForward(ONE_MINUTE_MS + REFRESH_MS);

    await expect(page.getByRole("status").filter({ hasText: "Sem tempo real" }))
      .toHaveText("Sem tempo real. Últimos dados das 12:00.");
    await expect(mapTrains(page)).toHaveCount(0);
    await expect(trainDetails(page)).toBeHidden();
    await expect(page.locator(".map-live-metric")).toHaveText("–comboios");
  });
});

test("se o comboio perdido era o último do mapa, explica primeiro porque fecharam os detalhes", async ({ page }) => {
  await mockCrossingTrains(page);
  await page.clock.install({ time: SERVICE_HOURS_INSTANT });
  await openMap3D(page);
  await openTrainDetailsWithKeyboard(page);
  await expect(trainDetails(page)).toBeVisible();

  await page.route("**/api/waiting/*", (route) => route.fulfill({ json: EMPTY_WAITING_RESPONSE }));
  const lostTrainNotice = page.getByRole("status").getByText(LOST_TRAIN_NOTICE);
  const emptyNotice = page.getByText("Sem comboios de momento.");
  await expect(async () => {
    await page.clock.fastForward(REFRESH_MS);
    await expect(lostTrainNotice).toBeVisible({ timeout: 1_000 });
  }).toPass();
  await expect(trainDetails(page)).toBeHidden();
  await expect(emptyNotice).toBeHidden();

  await page.clock.fastForward(REFRESH_MS);

  await expect(emptyNotice).toBeVisible();
  await expect(lostTrainNotice).toHaveCount(0);
});

test.describe("mapa da rede (comboio seguido)", () => {
  // O relógio real faz os comboios avançarem, para se ver quem a câmara acompanha.
  test.use({ hasFixedClock: false });

  test("a câmara segue o comboio até o utilizador arrastar o mapa", async ({ page }) => {
    // Com tempos sempre iguais, o comboio ficaria à espera em vez de avançar.
    await mockMovingTrains(page);
    await openMap3D(page, FOLLOWED_TRAIN_PATH);
    await expect(trainDetails(page)).toContainText("Em movimento");
    const train = page.locator(".map-train--selected");
    const station = stationButton(page, "Marquês de Pombal");
    await waitForCameraToStop(page, 2, train);

    const followedTrainStart = await elementCenter(train);
    const stationStart = await elementCenter(station);
    await expect.poll(async () => distance(await elementCenter(station), stationStart), { timeout: 15_000 })
      .toBeGreaterThan(8);
    expect(distance(await elementCenter(train), followedTrainStart)).toBeLessThan(4);

    await page.mouse.move(700, 300);
    await page.mouse.down();
    await page.mouse.move(760, 340, { steps: 5 });
    await page.mouse.up();
    // Sem seguir ninguém, a câmara tem de ficar mesmo parada, incluindo o embalo do arrasto.
    await waitForCameraToStop(page, 0.5);
    const freeTrainStart = await elementCenter(train);
    const freeStationStart = await elementCenter(station);

    await expect.poll(async () => distance(await elementCenter(train), freeTrainStart), { timeout: 15_000 })
      .toBeGreaterThan(8);
    expect(distance(await elementCenter(station), freeStationStart)).toBeLessThan(2);
    await expect(trainDetails(page)).toBeVisible();
  });
});

test.describe("mapa da rede (dispositivo lento)", () => {
  test.use({ hasFixedClock: false });

  test("acaba de carregar os comboios mesmo que cada envio demore mais do que um fotograma", async ({ page }) => {
    await delayWorkerMessages(page, 60);

    await openMap3D(page, FOLLOWED_TRAIN_PATH);

    await expect(trainDetails(page)).toContainText("Em movimento");
  });
});

test.describe("mapa da rede (desenho)", () => {
  const LINE_TOKENS = ["--blue", "--yellow", "--green", "--red"];
  // Muito menos do que ocupa o traçado de uma linha, muito mais do que o ruído dos contornos.
  const DRAWN_LINE_PIXELS = 300;
  // Ao seguir um comboio, cada um tem cerca de 13 px de largura.
  const MINIMUM_CROSSING_DISTANCE_PX = 14;

  test("desenha as quatro linhas e os comboios no WebGL", async ({ page }) => {
    await openMap3D(page);

    await expect(page.locator(".network-map__canvas")).toHaveAttribute("data-trains", "12");
    for (const token of LINE_TOKENS) {
      await expect.poll(() => countMapPixels(page, token), { message: token }).toBeGreaterThan(DRAWN_LINE_PIXELS);
    }
  });

  test("dois comboios em sentidos opostos cruzam-se em vias separadas", async ({ page }) => {
    await mockCrossingTrains(page);
    await openMap3D(page);
    await expect(mapTrains(page)).toHaveCount(2);

    await mapTrains(page).first().focus();
    await page.keyboard.press("Enter");
    await waitForCameraToStop(page, 1);

    const [first, second] = await Promise.all([0, 1].map((index) => elementCenter(mapTrains(page).nth(index))));
    expect(distance(first, second)).toBeGreaterThan(MINIMUM_CROSSING_DISTANCE_PX);
  });

  test("no diagrama, dois comboios em sentidos opostos não se sobrepõem", async ({ page }) => {
    await mockCrossingTrains(page);
    await openDiagram(page);
    await expect(diagramTrains(page)).toHaveCount(2);

    // As distâncias medem-se no referencial de um dos comboios, em que ele tem a altura do seu retângulo.
    const gap = await diagramTrains(page).evaluateAll(([first, second]) => {
      const [firstBody, secondBody] = [first, second]
        .map((train) => train.querySelector<SVGRectElement>(".metro-map-train__body")!);
      const secondToFirst = firstBody.getScreenCTM()!.inverse().multiply(secondBody.getScreenCTM()!);
      return Math.abs(secondToFirst.f) - firstBody.height.baseVal.value;
    });
    expect(gap).toBeGreaterThan(0);
  });

  test("volta a desenhar as linhas, com o filtro, depois de mudar o tema", async ({ page }) => {
    await openMap3D(page);
    await page.locator(".network-map__filters").getByRole("button", { name: "Azul" }).click();
    const darkStyle = page.waitForRequest("https://tiles.openfreemap.org/styles/dark");

    await page.emulateMedia({ colorScheme: "dark" });
    await darkStyle;
    await waitForMap3D(page);

    await expect(page.locator(".network-map__canvas")).toHaveAttribute("data-trains", "6");
    await expect.poll(() => countMapPixels(page, "--blue")).toBeGreaterThan(DRAWN_LINE_PIXELS);
    await expect.poll(() => countMapPixels(page, "--yellow")).toBeLessThan(DRAWN_LINE_PIXELS);
  });
});

test.describe("mapa da rede (teclado)", () => {
  test("traz para o ecrã o comboio que recebe o foco, sem abrir os detalhes", async ({ page }) => {
    await openMap3D(page, "/lisboa/mapa?estacao=AP");
    const train = page.getByRole("button", { name: "Amarela, sentido Odivelas" }).first();
    await expect(train).not.toBeInViewport();

    await train.focus();

    await expect(train).toBeInViewport();
    await expect(trainDetails(page)).toBeHidden();
    const scrolled = await page.locator(".network-map__gl, .maplibregl-canvas-container").evaluateAll((containers) => (
      containers.filter((container) => container.scrollLeft !== 0 || container.scrollTop !== 0).length
    ));
    expect(scrolled, "o browser não deve deslocar o mapa para mostrar o foco").toBe(0);
  });
});

test.describe("mapa da rede (alternativa)", () => {
  test("volta ao mapa 3D, ao regressar a rede, se o diagrama só apareceu por uma falha a meio", async ({ page }) => {
    await openMap3D(page);
    await mockMapStyleFailure(page);
    await page.emulateMedia({ colorScheme: "dark" });
    await expect(diagramTrains(page)).toHaveCount(12);

    // Uma tentativa ainda sem rede não impede a seguinte.
    const failedRetry = page.waitForResponse(MAP_STYLES_URL);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await failedRetry;
    await expect(diagramTrains(page)).toHaveCount(12);

    await page.unroute(MAP_STYLES_URL);
    await page.evaluate(() => window.dispatchEvent(new Event("online")));

    await waitForMap3D(page);
    await expect(page.locator(".network-map__svg")).toHaveCount(0);
  });

  test("mostra o diagrama quando o estilo do mapa 3D falha", async ({ page }) => {
    await mockMapStyleFailure(page);

    await page.goto("/lisboa/mapa");

    await expect(diagramTrains(page)).toHaveCount(12);
    await expect(page.locator(".network-map__canvas")).toHaveCount(0);
  });

  test("mostra o diagrama quando não há WebGL", async ({ page }) => {
    await disableWebGL(page);

    await page.goto("/lisboa/mapa");

    await expect(diagramTrains(page)).toHaveCount(12);
    await expect(page.locator(".network-map__canvas")).toHaveCount(0);

    // Neste dispositivo o 3D nunca funcionou: voltar a ter rede não o vai tentar outra vez.
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(diagramTrains(page)).toHaveCount(12);
    await expect(page.locator(".network-map__canvas, .map-3d-loading")).toHaveCount(0);
  });

  test("mostra o diagrama quando o worker do mapa 3D falha", async ({ page }) => {
    await page.context().route("**/maplibre-gl-worker*", (route) => route.abort());

    await page.goto("/lisboa/mapa");

    // As linhas nunca ficam carregadas, por isso o diagrama só aparece no fim do prazo do mapa.
    await expect(diagramTrains(page)).toHaveCount(12, { timeout: 20_000 });
    await expect(page.locator(".network-map__canvas")).toHaveCount(0);
  });

  test("mantém o mapa 3D quando só falham os mosaicos", async ({ page }) => {
    await page.route("https://tiles.openfreemap.org/e2e/**", (route) => route.fulfill({ status: 500 }));

    await openMap3D(page);

    await expect(mapTrains(page)).toHaveCount(12);
    await expect(page.locator(".network-map__svg")).toHaveCount(0);
  });

  test("troca o estilo do mapa com o tema e mantém os comboios", async ({ page }) => {
    await openMap3D(page);
    const darkStyle = page.waitForRequest("https://tiles.openfreemap.org/styles/dark");

    await page.emulateMedia({ colorScheme: "dark" });

    await darkStyle;
    await expect(mapTrains(page)).toHaveCount(12);
    await expect(page.locator(".network-map__svg")).toHaveCount(0);
  });
});

async function expectFrequenciesToFit(page: Page) {
  const frequencies = page.locator(".map-frequency-pill");
  await expect(frequencies.first()).toBeVisible();
  await expect(frequencies).toHaveText([/Azul.*\d+ min/, /Amarela.*\d+ min/, /Verde.*\d+ min/, /Vermelha.*\d+ min/]);
  const overflowingLines = await frequencies.evaluateAll((pills) => (
    pills.filter((pill) => pill.scrollWidth > pill.clientWidth).map((pill) => pill.textContent)
  ));
  expect(overflowingLines, "linhas com o conteúdo mais largo do que o seu espaço").toEqual([]);
}
