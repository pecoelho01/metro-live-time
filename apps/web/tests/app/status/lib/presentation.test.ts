import { afterEach, describe, expect, it, vi } from "vitest";
import type { ServiceDay, ServiceIncident, ServiceStatus } from "@/app/lib/service-status.types";
import { describeHistory, formatDateTime, formatDay, formatUptime, sortIncidents } from "@/app/status/lib/presentation";

function days(statuses: ServiceStatus[]): ServiceDay[] {
  return statuses.map((status) => ({ date: "2026-01-15", status, uptimePercentage: null }));
}

function incident(id: string, startedAt: string, endedAt: string | null): ServiceIncident {
  return { id, serviceId: "elevators", status: "outage", startedAt, endedAt };
}

describe("apresentação do estado das fontes", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each<[number | null, string]>([
    [null, "Sem dados"],
    [0, "0%"],
    [99.96, "99,96%"],
    [99.996, "99,99%"],
    [100, "100%"],
  ])("formata a disponibilidade %s como %s", (percentage, text) => {
    expect(formatUptime(percentage)).toBe(text);
  });

  it("mostra as datas e horas em hora de Lisboa", () => {
    expect(formatDateTime("2026-07-14T23:30:00Z")).toBe("15 de julho às 00:30");
    expect(formatDateTime("2026-01-14T23:30:00Z")).toBe("14 de janeiro às 23:30");
  });

  it("não muda o dia do histórico", () => {
    expect(formatDay("2026-01-14")).toBe("14 de janeiro");
  });

  it("não depende do fuso do dispositivo", async () => {
    vi.stubEnv("TZ", "Pacific/Kiritimati");
    // Os formatadores são criados no import, por isso o módulo tem de ser carregado já com o outro fuso.
    vi.resetModules();
    const presentation = await import("@/app/status/lib/presentation");

    expect(new Intl.DateTimeFormat().resolvedOptions().timeZone).toBe("Pacific/Kiritimati");
    expect(presentation.formatDay("2026-01-14")).toBe("14 de janeiro");
    expect(presentation.formatDateTime("2026-07-14T23:30:00Z")).toBe("15 de julho às 00:30");
  });

  it("resume o histórico e omite os estados sem dias", () => {
    const history = days(["operational", "operational", "degraded", "outage", "no_data", "no_data"]);

    expect(describeHistory(history))
      .toBe("Histórico de 6 dias: 2 operacionais, 1 com problemas, 1 em baixo, 2 sem dados");
    expect(describeHistory(days(["operational"]))).toBe("Histórico de 1 dia: 1 operacional");
  });

  it("ordena os incidentes abertos primeiro e depois pelo instante de início, sem alterar a lista", () => {
    const incidents = [
      incident("antigo", "2026-01-10T12:00:00Z", "2026-01-10T13:00:00Z"),
      // Como texto seria o maior, mas o instante é 11:30 UTC, anterior ao "recente".
      incident("com-fuso", "2026-01-12T12:30:00+01:00", "2026-01-12T13:00:00Z"),
      incident("recente", "2026-01-12T12:00:00Z", "2026-01-12T13:00:00Z"),
      incident("aberto", "2026-01-01T12:00:00Z", null),
    ];

    expect(sortIncidents(incidents).map(({ id }) => id)).toEqual(["aberto", "recente", "com-fuso", "antigo"]);
    expect(incidents[0].id).toBe("antigo");
  });
});
