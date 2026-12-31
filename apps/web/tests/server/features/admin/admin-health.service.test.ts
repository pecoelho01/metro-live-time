import { afterEach, describe, expect, it, vi } from "vitest";
import {
  getAdminHealth,
  overallHealthStatus,
  summarizeRealtimeStations,
} from "@/server/features/admin/admin-health.service";
import { lineStatusService } from "@/server/features/line-status/line-status.service";
import { stationsService } from "@/server/features/stations/stations.service";
import { createHttpError } from "@/server/http";

vi.mock("@/server/features/elevators/elevators.service", () => ({
  elevatorsService: { getStatus: vi.fn().mockRejectedValue(new Error("indisponível")) },
}));
vi.mock("@/server/features/line-status/line-status.service", () => ({
  lineStatusService: { getStatusWithSource: vi.fn().mockRejectedValue(new Error("indisponível")) },
}));
vi.mock("@/server/features/stations/stations.service", () => ({
  stationsService: { getDepartures: vi.fn().mockRejectedValue(new Error("indisponível")) },
}));

describe("estado global do diagnóstico", () => {
  it("apresenta o estado mais grave dos serviços", () => {
    expect(overallHealthStatus([
      { status: "available" },
      { status: "degraded" },
      { status: "unavailable" },
    ])).toBe("unavailable");
  });

  it("fica condicionado quando não existem serviços indisponíveis", () => {
    expect(overallHealthStatus([{ status: "available" }, { status: "degraded" }])).toBe("degraded");
  });

  it("inclui as perturbações operacionais no estado global", () => {
    expect(overallHealthStatus([{
      status: "available",
      lineChecks: [{ name: "Verde", status: "degraded", detail: "Circulação interrompida" }],
    }])).toBe("degraded");
  });

  it("não considera saudável um diagnóstico sem serviços", () => {
    expect(overallHealthStatus([])).toBe("unavailable");
  });
});

describe("diagnóstico dos tempos em tempo real", () => {
  const now = new Date("2026-08-09T09:01:30Z");

  it("conta apenas previsões válidas, atuais e da linha correta", () => {
    const summary = summarizeRealtimeStations([
      {
        stop_id: "AM",
        hora: "20260809005219",
        comboio: "34C",
        tempoChegada1: "--",
        destino: "54",
      },
      {
        stop_id: "AM",
        hora: "20260809100124",
        comboio: "3D",
        tempoChegada1: 237,
        destino: "60",
      },
      {
        stop_id: "MP",
        hora: "20260809100125",
        comboio: "5B",
        tempoChegada1: 129,
        destino: "43",
      },
      {
        stop_id: "MP",
        hora: "20260809100125",
        comboio: "6B",
        tempoChegada1: "286",
        destino: "48",
      },
      {
        stop_id: "desconhecida",
        hora: "20260809100125",
        comboio: "1C",
        tempoChegada1: 20,
        destino: "50",
      },
    ], now);

    expect(summary.stationCount).toBe(2);
    expect(summary.lineChecks).toEqual([
      {
        name: "Azul",
        status: "unavailable",
        detail: "0 / 18 estações",
      },
      {
        name: "Amarela",
        status: "available",
        detail: "1 / 13 estações",
      },
      {
        name: "Verde",
        status: "unavailable",
        detail: "0 / 13 estações",
      },
      {
        name: "Vermelha",
        status: "available",
        detail: "1 / 12 estações",
      },
    ]);
  });

  it("ignora previsões numéricas com um timestamp desatualizado", () => {
    const summary = summarizeRealtimeStations([{
      stop_id: "TE",
      hora: "20260809005218",
      comboio: "31C",
      tempoChegada1: 90,
      destino: "50",
    }], now);

    expect(summary.stationCount).toBe(0);
    expect(summary.lineChecks).toHaveLength(4);
    expect(summary.lineChecks.every((line) => (line.status === "unavailable"))).toBe(true);
    expect(summary.lineChecks.map((line) => line.detail)).toEqual([
      "0 / 18 estações",
      "0 / 13 estações",
      "0 / 13 estações",
      "0 / 12 estações",
    ]);
  });

  it("usa o destino quando o identificador do comboio não indica a linha", () => {
    const summary = summarizeRealtimeStations([{
      stop_id: "TE",
      hora: "20260809100125",
      tempoChegada1: 90,
      destino: "54",
    }], now);

    expect(summary.stationCount).toBe(1);
    expect(summary.lineChecks.find((line) => line.name === "Verde")).toEqual({
      name: "Verde",
      status: "available",
      detail: "1 / 13 estações",
    });
  });
});

describe("diagnóstico com o metro encerrado", () => {
  it("fica disponível e não marca as linhas como indisponíveis", async () => {
    vi.mocked(stationsService.getDepartures).mockResolvedValueOnce({ resposta: [], isClosed: true });

    const health = await getAdminHealth();

    const waitingTimesCheck = health.checks.find((check) => check.id === "waiting-times");
    expect(waitingTimesCheck).toMatchObject({
      status: "available",
      detail: "Metro encerrado, segundo a API do Metro",
    });
    expect(waitingTimesCheck?.lineChecks).toBeUndefined();
  });
});

describe("diagnóstico do histórico de interrupções", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("indica que a ligação ao histórico não está configurada", async () => {
    vi.stubEnv("SUPABASE_URL", "");
    vi.stubEnv("SUPABASE_SECRET_KEY", "");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");

    const health = await getAdminHealth();

    expect(health.configuration.interruptionHistory).toBe(false);
    expect(health.checks.find((check) => check.id === "interruptions")).toMatchObject({
      status: "unavailable",
      statusCode: 503,
      detail: "A ligação ao histórico não está configurada.",
    });
  });
});

describe("diagnóstico do estado das linhas", () => {
  it("fica indisponível com 502 quando a resposta é inválida", async () => {
    vi.mocked(lineStatusService.getStatusWithSource).mockRejectedValueOnce(createHttpError("Resposta inválida.", 502));

    const health = await getAdminHealth();

    expect(health.checks.find((check) => check.id === "line-status")).toMatchObject({
      status: "unavailable",
      statusCode: 502,
    });
  });

  it("mostra o estado real quando o Metro recusa as credenciais", async () => {
    vi.mocked(lineStatusService.getStatusWithSource).mockRejectedValueOnce(
      createHttpError("A fonte externa respondeu com um erro.", 502, undefined, 401),
    );

    const health = await getAdminHealth();

    expect(health.checks.find((check) => check.id === "line-status")).toMatchObject({
      status: "unavailable",
      statusCode: 401,
      detail: "A fonte recusou as credenciais configuradas.",
    });
  });

  it("não conta como recebido um estado que não é texto", async () => {
    vi.mocked(lineStatusService.getStatusWithSource).mockResolvedValueOnce({
      status: { resposta: { azul: " Ok", amarela: 1, verde: { estado: "Ok" }, vermelha: "  " } },
      source: "principal",
    });

    const health = await getAdminHealth();

    const lineStatusCheck = health.checks.find((check) => check.id === "line-status");
    expect(lineStatusCheck?.detail).toBe("1 / 4 linhas com estado atualizado");
    expect(lineStatusCheck?.lineChecks?.map((line) => line.received)).toEqual([true, false, false, false]);
  });

  const allOperational = { resposta: { azul: " Ok", amarela: " Ok", verde: " Ok", vermelha: " Ok" } };

  it.each([
    ["principal", "available", "4 / 4 linhas com estado atualizado"],
    ["alternativa", "degraded", "4 / 4 linhas com estado atualizado pela fonte alternativa; a principal falhou"],
  ] as const)("com a fonte %s fica %s", async (source, status, detail) => {
    vi.mocked(lineStatusService.getStatusWithSource).mockResolvedValueOnce({ status: allOperational, source });

    const health = await getAdminHealth();

    const lineStatusCheck = health.checks.find((check) => check.id === "line-status");
    expect(lineStatusCheck).toMatchObject({ status, detail });
    expect(lineStatusCheck?.lineChecks?.map((line) => line.status)).toEqual(Array(4).fill("available"));
  });

  it("continua indisponível quando a fonte alternativa não traz nenhuma linha reconhecida", async () => {
    vi.mocked(lineStatusService.getStatusWithSource).mockResolvedValueOnce({
      status: { resposta: {} },
      source: "alternativa",
    });

    const health = await getAdminHealth();

    expect(health.checks.find((check) => check.id === "line-status")?.status).toBe("unavailable");
  });
});
