import { describe, expect, it } from "vitest";
import { isLineStatusPayload } from "@/app/lib/metro/line-status";

describe("respostas do estado das linhas", () => {
  it.each([
    { resposta: { azul: " Ok", amarela: " Ok", verde: " Ok", vermelha: " Ok" }, codigo: "200" },
    { resposta: { verde: "Circulação interrompida" } },
  ])("aceita uma resposta com pelo menos uma linha com estado", (payload) => {
    expect(isLineStatusPayload(payload)).toBe(true);
  });

  it.each([
    null,
    [],
    {},
    { resposta: "Serviço indisponível" },
    { resposta: [] },
    { resposta: {} },
    { resposta: { azul: "  ", amarela: 1, verde: null, tipo_msg_az: "0" } },
  ])("recusa %j", (payload) => {
    expect(isLineStatusPayload(payload)).toBe(false);
  });
});
