import { describe, expect, it } from "vitest";
import { getNetworkById } from "@/app/lib/metro/config";
import {
  evaluateElevators,
  evaluateFailure,
  evaluateLineStatus,
  evaluateWaitingTimes,
  isOwnConfigurationFailure,
} from "@/server/features/service-status/service-status.evaluation";
import { createInvalidMetroResponseError } from "@/server/shared/metro-api/metro-api.client";
import { createHttpError } from "@/server/http";
import fullNetworkWaiting from "../../../e2e/fixtures/data/lisboa/waiting-rede-completa.json";

const OPERATIONAL = { status: "operational", errorType: null };
const ALL_LINES = { azul: " Ok", amarela: " Ok", verde: " Ok", vermelha: " Ok" };
// Em janeiro, a hora de Lisboa é igual à UTC.
const DURING_SERVICE = new Date("2026-01-15T12:00:00Z");
const CLOSED = new Date("2026-01-15T03:00:00Z");
const FRESH_HOUR = "20260115120000";
const STALE_HOUR = "20260115110000";
const STATION_CODES = getNetworkById("lisbon").stations.map((station) => station.code);
const HALF_OF_STATIONS = Math.ceil(STATION_CODES.length / 2);

function waitingRecords(stationCount: number, hora: string) {
  return STATION_CODES.slice(0, stationCount).map((stop_id) => ({ stop_id, hora }));
}

function elevatorsPage(labels: string[]): string {
  const rows = labels.map((label, index) => `<tr><td></td><td>${index}</td><td>Cais</td><td>${label}</td></tr>`);
  return `<div class="accordionElev__title"><div>Areeiro</div></div><table><tbody>${rows.join("")}</tbody></table>`;
}

describe("avaliação do estado das linhas", () => {
  it.each([
    ["linhas normais", ALL_LINES],
    ["uma linha interrompida", { ...ALL_LINES, verde: "Circulação interrompida" }],
  ])("é operacional com %s", (_description, resposta) => {
    expect(evaluateLineStatus({ resposta })).toEqual(OPERATIONAL);
  });

  it("é degradada quando falta o texto de uma linha", () => {
    expect(evaluateLineStatus({ resposta: { ...ALL_LINES, azul: " " } }))
      .toEqual({ status: "degraded", errorType: "partial_data" });
  });

  it.each([
    ["sem nenhuma linha com texto", { resposta: {} }],
    ["com outro formato", "<html>"],
  ])("é uma falha %s", (_description, payload) => {
    expect(evaluateLineStatus(payload)).toEqual({ status: "outage", errorType: "invalid_response" });
  });
});

describe("avaliação dos elevadores", () => {
  it("é operacional mesmo com um elevador avariado", () => {
    expect(evaluateElevators(elevatorsPage(["Operacional", "Fora de serviço"]))).toEqual(OPERATIONAL);
  });

  it("é degradada com um equipamento sem estado", () => {
    expect(evaluateElevators(elevatorsPage(["Operacional", ""])))
      .toEqual({ status: "degraded", errorType: "partial_data" });
  });

  it("é uma falha sem estações", () => {
    expect(evaluateElevators("<html></html>")).toEqual({ status: "outage", errorType: "empty_response" });
  });
});

describe("avaliação dos tempos de espera em serviço", () => {
  it("é operacional com a captura da rede completa, apesar dos registos antigos", () => {
    const now = new Date("2026-12-29T18:16:00Z");

    expect(evaluateWaitingTimes(fullNetworkWaiting, now)).toEqual(OPERATIONAL);
  });

  it("é operacional com metade das estações atualizadas", () => {
    const resposta = waitingRecords(HALF_OF_STATIONS, FRESH_HOUR);

    expect(evaluateWaitingTimes({ resposta }, DURING_SERVICE)).toEqual(OPERATIONAL);
  });

  it("indica dados em falta quando vêm menos de metade das estações", () => {
    const resposta = waitingRecords(HALF_OF_STATIONS - 1, FRESH_HOUR);

    expect(evaluateWaitingTimes({ resposta }, DURING_SERVICE))
      .toEqual({ status: "degraded", errorType: "partial_data" });
  });

  it("conta estações atualizadas e não registos", () => {
    const resposta = waitingRecords(10, FRESH_HOUR).flatMap((record) => [record, record, record, record]);

    expect(evaluateWaitingTimes({ resposta }, DURING_SERVICE))
      .toEqual({ status: "degraded", errorType: "partial_data" });
  });

  it("indica dados antigos quando as estações vêm mas não estão atualizadas", () => {
    const resposta = waitingRecords(STATION_CODES.length, STALE_HOUR);

    expect(evaluateWaitingTimes({ resposta }, DURING_SERVICE))
      .toEqual({ status: "degraded", errorType: "stale_data" });
  });

  it.each([
    ["sem registos", []],
    ["só com estações desconhecidas", [{ stop_id: "XX", hora: FRESH_HOUR }]],
  ])("é uma falha %s", (_description, resposta) => {
    expect(evaluateWaitingTimes({ resposta }, DURING_SERVICE))
      .toEqual({ status: "outage", errorType: "empty_response" });
  });

  it.each([
    ["uma mensagem em texto", { resposta: "Serviço encerrado", codigo: "200" }],
    ["outro formato", { raw: "<html>" }],
  ])("é uma falha com %s", (_description, payload) => {
    expect(evaluateWaitingTimes(payload, DURING_SERVICE))
      .toEqual({ status: "outage", errorType: "invalid_response" });
  });
});

describe("avaliação dos tempos de espera fora de serviço", () => {
  it.each([
    ["uma lista vazia", { resposta: [] }],
    ["registos antigos", { resposta: waitingRecords(2, STALE_HOUR) }],
    ["uma mensagem com código 200", { resposta: "Serviço encerrado", codigo: "200" }],
    ["uma mensagem sem código", { resposta: "Serviço encerrado" }],
  ])("é operacional com %s", (_description, payload) => {
    expect(evaluateWaitingTimes(payload, CLOSED)).toEqual(OPERATIONAL);
  });

  it.each([
    ["uma mensagem com outro código", { resposta: "Erro interno", codigo: "500" }],
    ["uma mensagem vazia", { resposta: " ", codigo: "200" }],
    ["outro formato", "<html>"],
  ])("é uma falha com %s", (_description, payload) => {
    expect(evaluateWaitingTimes(payload, CLOSED)).toEqual({ status: "outage", errorType: "invalid_response" });
  });

  it("aplica a margem na abertura e no fecho", () => {
    const resposta: unknown[] = [];
    const statusAt = (time: string) => evaluateWaitingTimes({ resposta }, new Date(`2026-01-15T${time}:00Z`)).status;

    expect(["06:59", "07:00", "00:35", "00:36"].map(statusAt))
      .toEqual(["operational", "outage", "outage", "operational"]);
  });
});

describe("avaliação da circulação encerrada", () => {
  it.each([
    ["em serviço", DURING_SERVICE],
    ["fora de serviço", CLOSED],
  ])("é operacional %s", (_description, now) => {
    expect(evaluateWaitingTimes({ resposta: "Circulação encerrada", codigo: "200" }, now)).toEqual(OPERATIONAL);
  });
});

describe("avaliação das falhas do pedido", () => {
  it.each([
    ["JSON inválido", createHttpError("", 502, { error: "invalid_upstream_response" }), "invalid_response"],
    ["formato inválido", createInvalidMetroResponseError(), "invalid_response"],
    ["tempo limite", createHttpError("", 504), "timeout"],
    ["um 504 do fornecedor", createHttpError("", 502, undefined, 504), "http_error"],
    ["erro de rede", new Error("ECONNRESET"), "network_error"],
  ])("classifica %s", (_description, error, errorType) => {
    expect(evaluateFailure(error)).toEqual({ status: "outage", errorType });
  });

  it.each([
    ["credenciais em falta", createHttpError("", 503, { error: "missing_credentials" }), true],
    ["um 401", createHttpError("", 502, undefined, 401), true],
    ["um 403", createHttpError("", 502, undefined, 403), true],
    ["um 500", createHttpError("", 502, undefined, 500), false],
  ])("reconhece %s como problema de configuração: %s", (_description, error, expected) => {
    expect(isOwnConfigurationFailure(error)).toBe(expected);
  });
});
