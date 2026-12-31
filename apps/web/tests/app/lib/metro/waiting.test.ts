import { describe, expect, it } from "vitest";
import { isClosedWaitingPayload, isWaitingPayload, waitingPayloadForStation } from "@/app/lib/metro/waiting";

describe("respostas de tempos de espera", () => {
  const payload = {
    resposta: [{ stop_id: "AM", tempoChegada1: 20 }, { stop_id: "MP", tempoChegada1: 50 }],
    codigo: "200",
  };

  it("fica só com os registos da estação e mantém os restantes campos", () => {
    expect(waitingPayloadForStation(payload, "am")).toEqual({
      resposta: [{ stop_id: "AM", tempoChegada1: 20 }],
      codigo: "200",
    });
  });

  it("devolve null quando a estação não tem registos", () => {
    expect(waitingPayloadForStation(payload, "SA")).toBeNull();
  });

  it("devolve o encerramento a qualquer estação, sem filtrar", () => {
    const closed = { resposta: [], isClosed: true };

    expect(waitingPayloadForStation(closed, "am")).toBe(closed);
  });

  it("só considera encerrado com o campo do contrato", () => {
    expect(isClosedWaitingPayload({ resposta: [], isClosed: true })).toBe(true);
    expect(isClosedWaitingPayload({ resposta: [] })).toBe(false);
    expect(isClosedWaitingPayload({ resposta: [], isClosed: "true" })).toBe(false);
    expect(isClosedWaitingPayload(null)).toBe(false);
    // O texto do fornecedor só é reconhecido no servidor.
    expect(isWaitingPayload({ resposta: "Circulação encerrada" })).toBe(false);
    expect(isClosedWaitingPayload({ resposta: "Circulação encerrada" })).toBe(false);
  });

  it("recusa respostas sem lista de registos", () => {
    expect(isWaitingPayload(payload)).toBe(true);
    expect(isWaitingPayload({ resposta: "Serviço encerrado" })).toBe(false);
    expect(isWaitingPayload(null)).toBe(false);
    expect(isWaitingPayload({ resposta: [null] })).toBe(false);
    expect(isWaitingPayload({ resposta: ["AM"] })).toBe(false);
    expect(isWaitingPayload({ resposta: [] })).toBe(true);
    expect(isWaitingPayload({ resposta: [{ stop_id: "AP", tempoChegada1: "--" }] })).toBe(true);
  });
});
