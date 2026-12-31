import { describe, expect, it } from "vitest";
import { isClosedMetroResponse, mapWaitingResponse } from "@/server/features/stations/stations.mapper";

describe("resposta de tempos do Metro", () => {
  it.each([
    "Circulação encerrada",
    "circulação encerrada.",
    "CIRCULAÇÃO ENCERRADA",
    "Circulacao Encerrada",
    "  Circulação encerrada. ",
  ])("reconhece o metro encerrado em %j", (resposta) => {
    expect(isClosedMetroResponse({ resposta, codigo: "200" })).toBe(true);
    expect(mapWaitingResponse({ resposta, codigo: "200" })).toEqual({ resposta: [], isClosed: true });
  });

  it.each([
    "Serviço encerrado",
    "Estação encerrada",
    "Circulação encerrada na linha Azul",
    "Circulação encerrada..",
    "",
  ])("não reconhece o texto %j", (resposta) => {
    expect(isClosedMetroResponse({ resposta })).toBe(false);
    expect(() => mapWaitingResponse({ resposta })).toThrow(expect.objectContaining({ status: 502 }));
  });

  it("mantém uma lista de registos tal como vem", () => {
    const response = { resposta: [{ stop_id: "AP", tempoChegada1: 90 }], codigo: "200" };

    expect(mapWaitingResponse(response)).toBe(response);
  });
});
