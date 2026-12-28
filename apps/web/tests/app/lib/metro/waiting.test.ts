import { describe, expect, it } from "vitest";
import { isWaitingPayload, waitingPayloadForStation } from "@/app/lib/metro/waiting";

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
