import { describe, expect, it } from "vitest";
import { mapServiceStatusSummary } from "@/server/features/service-status/service-status.mapper";

const LATEST = [
  { service_id: "waiting-times", status: "operational", checked_at: "2026-12-30T12:00:00+00:00", is_recent: true },
  { service_id: "line-status", status: "outage", checked_at: "2026-12-30T11:00:00+00:00", is_recent: false },
  { service_id: "elevators", status: "degraded", checked_at: "2026-12-30T12:00:01.5+00:00", is_recent: true },
];

function dayRow(overrides: Record<string, unknown> = {}) {
  return {
    service_id: "waiting-times",
    day: "2026-12-30",
    total: 10_000,
    outages: 1,
    has_confirmed_outage: false,
    has_confirmed_degradation: false,
    ...overrides,
  };
}

function summary(overrides: Record<string, unknown> = {}) {
  return { today: "2026-12-30", latest: LATEST, days: [], incidents: [], ...overrides };
}

describe("resumo do estado dos serviços", () => {
  it("devolve sempre três serviços com 90 dias, mesmo sem medições", () => {
    const payload = mapServiceStatusSummary(summary({ latest: [] }));

    expect(payload).toMatchObject({ status: "no_data", checkedAt: null, incidents: [] });
    expect(payload.services.map((service) => service.id)).toEqual(["waiting-times", "line-status", "elevators"]);
    for (const service of payload.services) {
      expect(service).toMatchObject({ status: "no_data", uptimePercentage: null });
      expect(service.days).toHaveLength(90);
      expect(service.days[0]).toEqual({ date: "2026-10-02", status: "no_data", uptimePercentage: null });
      expect(service.days[89].date).toBe("2026-12-30");
    }
  });

  it("deixa como no_data os dias sem medições e soma as medições na disponibilidade", () => {
    const days = [
      dayRow({ day: "2026-12-28", total: 3, outages: 1, has_confirmed_outage: true }),
      dayRow({ day: "2026-12-30", total: 1, outages: 0, has_confirmed_degradation: true }),
    ];

    const [waitingTimes] = mapServiceStatusSummary(summary({ days })).services;

    expect(waitingTimes.uptimePercentage).toBe(75);
    expect(waitingTimes.days.slice(-3)).toEqual([
      { date: "2026-12-28", status: "outage", uptimePercentage: 66.66 },
      { date: "2026-12-29", status: "no_data", uptimePercentage: null },
      { date: "2026-12-30", status: "degraded", uptimePercentage: 100 },
    ]);
  });

  it("arredonda para baixo e não muda a cor por uma falha isolada", () => {
    const [waitingTimes] = mapServiceStatusSummary(summary({ days: [dayRow()] })).services;

    expect(waitingTimes.uptimePercentage).toBe(99.99);
    expect(waitingTimes.days[89]).toEqual({ date: "2026-12-30", status: "operational", uptimePercentage: 99.99 });
  });

  it("marca como no_data uma medição antiga e escolhe o pior estado global", () => {
    const payload = mapServiceStatusSummary(summary());

    expect(payload.services.map((service) => service.status)).toEqual(["operational", "no_data", "degraded"]);
    expect(payload.status).toBe("degraded");
    expect(payload.checkedAt).toBe("2026-12-30T12:00:01.500Z");
  });

  it.each([
    ["operational com no_data", ["operational", "operational"], "no_data"],
    ["degraded com outage", ["degraded", "outage", "operational"], "outage"],
  ])("escolhe o pior estado global: %s", (_description, statuses, expected) => {
    const latest = statuses.map((status, index) => ({ ...LATEST[0], service_id: LATEST[index].service_id, status }));

    expect(mapServiceStatusSummary(summary({ latest })).status).toBe(expected);
  });

  it("converte o fim de um incidente para ISO UTC", () => {
    const incidents = [{
      id: "elevators-1",
      service_id: "elevators",
      status: "degraded",
      started_at: "2026-12-30T10:00:00+00:00",
      ended_at: "2026-12-30T11:30:00+01:00",
    }];

    const [incident] = mapServiceStatusSummary(summary({ incidents })).incidents;

    expect(incident.endedAt).toBe("2026-12-30T10:30:00.000Z");
  });

  it("converte os incidentes para o contrato", () => {
    const incidents = [
      {
        id: "elevators-1",
        service_id: "elevators",
        status: "outage",
        started_at: "2026-12-30T10:00:00+00:00",
        ended_at: null,
      },
    ];

    expect(mapServiceStatusSummary(summary({ incidents })).incidents).toEqual([
      {
        id: "elevators-1",
        serviceId: "elevators",
        status: "outage",
        startedAt: "2026-12-30T10:00:00.000Z",
        endedAt: null,
      },
    ]);
  });

  it.each([
    ["vazio", null],
    ["sem a data de hoje", summary({ today: "hoje" })],
    ["com um serviço desconhecido", summary({ latest: [{ ...LATEST[0], service_id: "porto" }] })],
    ["com mais falhas do que medições", summary({ days: [dayRow({ total: 1, outages: 2 })] })],
    ["com um incidente sem data", summary({ incidents: [{ id: "a", service_id: "elevators", status: "outage" }] })],
    ["sem a lista de dias", summary({ days: undefined })],
  ])("rejeita um payload %s", (_description, payload) => {
    expect(() => mapServiceStatusSummary(payload)).toThrow(
      expect.objectContaining({ status: 503, payload: expect.objectContaining({ error: "service_status_unavailable" }) }),
    );
  });
});
