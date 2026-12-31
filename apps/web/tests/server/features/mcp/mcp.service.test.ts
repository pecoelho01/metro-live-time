import { describe, expect, it, vi } from "vitest";
import { McpService, McpToolError } from "@/server/features/mcp/mcp.service";

const MIDDAY = new Date("2026-12-28T12:00:00Z");
const AFTER_SERVICE = new Date("2026-12-29T02:55:00Z");
const SUPPLIER_TEXT = "segredo-do-fornecedor";

const statusPayload = { resposta: { azul: " Ok", amarela: " Ok", verde: " Ok", vermelha: "Circulação interrompida" } };
const counts = { last24Hours: 1, last7Days: 2, last30Days: 3 };
const summary = {
  ...counts,
  lines: { Azul: counts, Amarela: counts, Verde: counts, Vermelha: counts },
  updatedAt: null,
};

function createService() {
  const dependencies = {
    stationsService: { getDepartures: vi.fn().mockResolvedValue({ resposta: [] }) },
    lineStatusService: { getStatus: vi.fn().mockResolvedValue(statusPayload) },
    cachedInterruptionSummary: { getSummary: vi.fn().mockResolvedValue(summary) },
  };
  return { service: new McpService(dependencies), ...dependencies };
}

function supplierFailure() {
  return vi.fn().mockRejectedValue(new Error(SUPPLIER_TEXT));
}

function errorMessage(operation: () => unknown): Promise<string> {
  return Promise.resolve()
    .then(operation)
    .then(
      () => Promise.reject(new Error("Era esperado um erro.")),
      (error: unknown) => {
        expect(error).toBeInstanceOf(McpToolError);
        return error instanceof McpToolError ? error.message : "";
      },
    );
}

describe("pesquisa de estações", () => {
  const { service } = createService();

  it.each(["Baixa Chiado", "baixa-chiado", "BAIXA/CHIADO", "bc"])("encontra a Baixa-Chiado com %s", (query) => {
    expect(service.searchStations({ query }).stations[0]).toMatchObject({ code: "BC", network: "lisboa" });
  });

  it("ignora acentos e devolve primeiro a correspondência exata", () => {
    const { stations } = service.searchStations({ query: "marqués" });

    expect(stations.map((station) => station.name)).toEqual(["Marques", "Marquês de Pombal"]);
  });

  it("filtra pela rede e limita a 20 resultados", () => {
    const { stations } = service.searchStations({ query: "a", network: "porto" });

    expect(stations).toHaveLength(20);
    expect(stations.every((station) => station.network === "porto")).toBe(true);
  });

  it("devolve uma lista vazia quando a pesquisa não tem letras nem algarismos", () => {
    expect(service.searchStations({ query: "---" })).toEqual({ stations: [] });
  });
});

describe("resolução da estação", () => {
  it.each(["Aeroporto", "Marquês"])("pede para desambiguar %s entre as duas redes", async (station) => {
    const { service, stationsService } = createService();

    const message = await errorMessage(() => service.getStationTimes({ station }, MIDDAY));

    expect(message).toContain('network "lisboa"');
    expect(message).toContain('network "porto"');
    expect(stationsService.getDepartures).not.toHaveBeenCalled();
  });

  it.each([
    [{ station: "Marquês", network: "porto" as const }, "P5775"],
    [{ station: "MP" }, "MP"],
    [{ station: "Marquês de Pombal" }, "MP"],
    [{ station: "baixa chiado" }, "BC"],
  ])("resolve %o", async (input, code) => {
    const { service } = createService();

    const times = await service.getStationTimes(input, MIDDAY);

    expect(times.station.code).toBe(code);
  });

  it("sugere estações parecidas sem escolher pelo utilizador", async () => {
    const { service } = createService();

    const partial = await errorMessage(() => service.getStationTimes({ station: "Pombal" }, MIDDAY));
    const misspelled = await errorMessage(() => service.getStationTimes({ station: "Saldana" }, MIDDAY));

    expect(partial).toContain("Marquês de Pombal");
    expect(misspelled).toContain("Saldanha");
  });

  it("aconselha search_stations quando não há parecidas", async () => {
    const { service } = createService();

    const message = await errorMessage(() => service.getStationTimes({ station: "qqqq" }, MIDDAY));

    expect(message).toContain("search_stations");
  });

  it("indica as linhas disponíveis quando a linha não serve a estação", async () => {
    const { service, stationsService } = createService();

    const message = await errorMessage(() => service.getStationTimes({ station: "MP", line: "Verde" }, MIDDAY));

    expect(message).toContain("Azul, Amarela");
    expect(stationsService.getDepartures).not.toHaveBeenCalled();
  });
});

describe("tempos de uma estação", () => {
  const liveRecord = {
    stop_id: "MP",
    destino: "43",
    tempoChegada1: 60,
    tempoChegada2: 200,
    tempoChegada3: 400,
  };

  it("devolve três comboios em tempo real e marca as direções estimadas", async () => {
    const { service, stationsService } = createService();
    stationsService.getDepartures.mockResolvedValue({ resposta: [liveRecord] });

    const times = await service.getStationTimes({ station: "MP", line: "linha amarela" }, MIDDAY);

    const live = times.directions.find((direction) => direction.source === "live");
    expect(live).toMatchObject({ line: "Amarela", destination: "Odivelas" });
    expect(live?.trains.map((train) => train.waitSeconds)).toEqual([60, 200, 400]);
    expect(times.directions.map((direction) => direction.source).sort()).toEqual(["estimated", "live"]);
    expect(times.checkedAt).toBe(MIDDAY.toISOString());
    expect(times.warnings).toEqual([expect.stringContaining("Há direções sem dados em tempo real")]);
  });

  it("não avisa quando todas as direções têm tempos reais", async () => {
    const { service, stationsService } = createService();
    stationsService.getDepartures.mockResolvedValue({ resposta: [liveRecord, { ...liveRecord, destino: "48" }] });

    const times = await service.getStationTimes({ station: "MP", line: "Amarela" }, MIDDAY);

    expect(times.directions.map((direction) => direction.source)).toEqual(["live", "live"]);
    expect(times.warnings).toEqual([]);
  });

  it("aceita o formato antigo em minutos", async () => {
    const { service, stationsService } = createService();
    stationsService.getDepartures.mockResolvedValue({
      resposta: [{ stop_id: "MP", destino: "43", tempoEspera: "3" }],
    });

    const times = await service.getStationTimes({ station: "MP" }, MIDDAY);

    const live = times.directions.find((direction) => direction.source === "live");
    expect(live?.trains).toEqual([{ destination: "Odivelas", waitSeconds: 180, wait: "3m" }]);
  });

  it("apresenta estimativas com aviso quando a API do Metro falha", async () => {
    const { service, stationsService } = createService();
    stationsService.getDepartures = supplierFailure();

    const times = await service.getStationTimes({ station: "MP" }, MIDDAY);

    expect(times.directions.length).toBeGreaterThan(0);
    expect(times.directions.every((direction) => direction.source === "estimated")).toBe(true);
    expect(times.warnings).toEqual([expect.stringContaining("não respondeu")]);
    expect(JSON.stringify(times)).not.toContain(SUPPLIER_TEXT);
  });

  it("não estima partidas com a circulação encerrada, mesmo ao meio-dia", async () => {
    const { service, stationsService } = createService();
    stationsService.getDepartures.mockResolvedValue({ resposta: [], isClosed: true });

    const times = await service.getStationTimes({ station: "MP" }, MIDDAY);

    expect(times.directions).toEqual([]);
    expect(times.warnings).toEqual(["O Metro de Lisboa indica que a circulação está encerrada. Não há partidas."]);
  });

  it("estima sempre o Porto sem consultar serviços de Lisboa", async () => {
    const { service, stationsService, lineStatusService, cachedInterruptionSummary } = createService();

    const times = await service.getStationTimes({ station: "Trindade", network: "porto" }, MIDDAY);

    expect(times.directions.length).toBeGreaterThan(0);
    expect(times.directions.every((direction) => direction.source === "estimated")).toBe(true);
    expect(times.warnings).toEqual([expect.stringContaining("Os tempos desta rede são estimados")]);
    expect(stationsService.getDepartures).not.toHaveBeenCalled();
    expect(lineStatusService.getStatus).not.toHaveBeenCalled();
    expect(cachedInterruptionSummary.getSummary).not.toHaveBeenCalled();
  });

  it("avisa quando não há partidas previstas", async () => {
    const { service } = createService();

    const times = await service.getStationTimes({ station: "MP" }, AFTER_SERVICE);

    expect(times.directions).toEqual([]);
    expect(times.warnings).toEqual(["Não há partidas previstas neste momento."]);
  });
});

describe("estado e interrupções das linhas", () => {
  it("junta o estado ao histórico de todas as linhas de Lisboa", async () => {
    const { service } = createService();

    const stats = await service.getLineStats({});

    expect(stats.network).toBe("lisboa");
    expect(stats.lines).toHaveLength(4);
    expect(stats.lines[3]).toEqual({ line: "Vermelha", status: "Circulação interrompida", interruptions: counts });
    expect(stats.warnings).toEqual([]);
  });

  it("devolve status null com aviso quando o estado falha", async () => {
    const { service, lineStatusService } = createService();
    lineStatusService.getStatus = supplierFailure();

    const stats = await service.getLineStats({ line: "Linha Azul" });

    expect(stats.lines).toEqual([{ line: "Azul", status: null, interruptions: counts }]);
    expect(stats.warnings).toEqual([expect.stringContaining("estado atual")]);
    expect(JSON.stringify(stats)).not.toContain(SUPPLIER_TEXT);
  });

  it("devolve interrupções null com aviso quando o histórico falha", async () => {
    const { service, cachedInterruptionSummary } = createService();
    cachedInterruptionSummary.getSummary = supplierFailure();

    const stats = await service.getLineStats({ line: "Azul" });

    expect(stats.lines).toEqual([{ line: "Azul", status: "Operacional", interruptions: null }]);
    expect(stats.warnings).toEqual([expect.stringContaining("histórico")]);
    expect(JSON.stringify(stats)).not.toContain(SUPPLIER_TEXT);
  });

  it("avisa quando uma linha não tem estado", async () => {
    const { service, lineStatusService } = createService();
    lineStatusService.getStatus.mockResolvedValue({ resposta: { azul: " Ok" } });

    const stats = await service.getLineStats({ line: "Verde" });

    expect(stats.lines[0].status).toBeNull();
    expect(stats.warnings).toEqual(["Sem dados sobre o estado atual da linha Verde."]);
  });

  it("falha com uma mensagem genérica quando ambas as fontes falham", async () => {
    const { service, lineStatusService, cachedInterruptionSummary } = createService();
    lineStatusService.getStatus = supplierFailure();
    cachedInterruptionSummary.getSummary = supplierFailure();

    const message = await errorMessage(() => service.getLineStats({}));

    expect(message).not.toContain(SUPPLIER_TEXT);
  });

  it.each([{ network: "porto" as const }, { line: "Bx" }])("indica indisponibilidade no Porto com %o", async (input) => {
    const { service, lineStatusService, cachedInterruptionSummary } = createService();

    const stats = await service.getLineStats(input);

    expect(stats).toMatchObject({ network: "porto", lines: [] });
    expect(stats.warnings).toHaveLength(1);
    expect(lineStatusService.getStatus).not.toHaveBeenCalled();
    expect(cachedInterruptionSummary.getSummary).not.toHaveBeenCalled();
  });

  it("indica as linhas válidas quando a linha é desconhecida", async () => {
    const { service } = createService();

    const message = await errorMessage(() => service.getLineStats({ line: "Rosa" }));

    expect(message).toContain("Azul, Amarela, Verde, Vermelha");
  });
});
