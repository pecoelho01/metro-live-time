import { describe, expect, it } from "vitest";
import type { ServiceStatusPayload } from "@/app/lib/service-status.types";
import { parseServiceStatus } from "@/app/status/lib/service-status-payload";

const DAY = { date: "2026-01-15", status: "operational", uptimePercentage: 100 };
const SERVICE = { id: "waiting-times", status: "operational", uptimePercentage: 99.96, days: [DAY] };
const INCIDENT = {
  id: "1",
  serviceId: "line-status",
  status: "degraded",
  startedAt: "2026-01-15T10:00:00Z",
  endedAt: null,
};
const PAYLOAD = {
  status: "operational",
  checkedAt: "2026-01-15T12:00:00Z",
  services: [SERVICE, { ...SERVICE, id: "line-status" }, { ...SERVICE, id: "elevators" }],
  incidents: [INCIDENT],
};

function withService(changes: object) {
  return { ...PAYLOAD, services: [{ ...SERVICE, ...changes }, ...PAYLOAD.services.slice(1)] };
}

function withDay(changes: object) {
  return withService({ days: [{ ...DAY, ...changes }] });
}

function withIncident(changes: object) {
  return { ...PAYLOAD, incidents: [{ ...INCIDENT, ...changes }] };
}

function emptyHistory(days: ServiceStatusPayload["services"][number]["days"]) {
  return {
    status: "no_data",
    checkedAt: null,
    services: PAYLOAD.services.map(({ id }) => ({ id, status: "no_data", uptimePercentage: null, days })),
    incidents: [],
  };
}

describe("parseServiceStatus", () => {
  it("aceita uma resposta completa, em qualquer ordem das fontes", () => {
    const reversed = { ...PAYLOAD, services: [...PAYLOAD.services].reverse() };

    expect(parseServiceStatus(PAYLOAD)).toEqual(PAYLOAD);
    expect(parseServiceStatus(reversed)).toEqual(reversed);
  });

  it("aceita o histórico vazio, sem dias ou com 90 dias sem dados", () => {
    const noDataDays = Array.from({ length: 90 }, () => (
      { date: "2026-01-15", status: "no_data" as const, uptimePercentage: null }
    ));

    expect(parseServiceStatus(emptyHistory([])).checkedAt).toBeNull();
    expect(parseServiceStatus(emptyHistory(noDataDays)).services[0].days).toHaveLength(90);
  });

  it.each<[string, unknown]>([
    ["não é um objeto", "<html>"],
    ["estado geral desconhecido", { ...PAYLOAD, status: "ok" }],
    ["estado herdado do protótipo", { ...PAYLOAD, status: "toString" }],
    ["última verificação inválida", { ...PAYLOAD, checkedAt: "ontem" }],
    ["falta uma fonte", { ...PAYLOAD, services: PAYLOAD.services.slice(1) }],
    ["fonte repetida", { ...PAYLOAD, services: [SERVICE, SERVICE, PAYLOAD.services[2]] }],
    ["fonte a mais", { ...PAYLOAD, services: [...PAYLOAD.services, SERVICE] }],
    ["fonte desconhecida", withService({ id: "porto" })],
    ["estado da fonte desconhecido", withService({ status: "ok" })],
    ["disponibilidade acima de 100", withService({ uptimePercentage: 101 })],
    ["disponibilidade em texto", withService({ uptimePercentage: "99" })],
    ["disponibilidade do dia negativa", withDay({ uptimePercentage: -1 })],
    ["disponibilidade do dia não finita", withDay({ uptimePercentage: Number.NaN })],
    ["dias em falta", withService({ days: undefined })],
    ["mais de 90 dias", withService({ days: Array.from({ length: 91 }, () => DAY) })],
    ["dia com formato errado", withDay({ date: "15/01/2026" })],
    ["dia que não existe", withDay({ date: "2026-02-30" })],
    ["mês que não existe", withDay({ date: "2026-13-01" })],
    ["estado do dia desconhecido", withDay({ status: "ok" })],
    ["incidentes em falta", { ...PAYLOAD, incidents: null }],
    ["incidente sem id", withIncident({ id: "" })],
    ["incidente de fonte desconhecida", withIncident({ serviceId: "porto" })],
    ["incidente operacional", withIncident({ status: "operational" })],
    ["início inválido", withIncident({ startedAt: "agora" })],
    ["fim em falta", withIncident({ endedAt: undefined })],
    ["fim inválido", withIncident({ endedAt: "" })],
  ])("rejeita: %s", (_rule, payload) => {
    expect(() => parseServiceStatus(payload)).toThrow("Resposta do estado das fontes inválida.");
  });
});
