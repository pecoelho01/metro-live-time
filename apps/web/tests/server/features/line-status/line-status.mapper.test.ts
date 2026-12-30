import { describe, expect, it } from "vitest";
import { mapAlternativeLineStatus } from "@/server/features/line-status/line-status.mapper";

/** Resposta real de `estadoLinha/todos`, incluindo o espaço antes de "Ok". */
const REAL_RESPONSE = {
  resposta: {
    amarela: " Ok",
    azul: " Ok",
    verde: " Ok",
    vermelha: " Ok",
    tipo_msg_am: "0",
    tipo_msg_az: "0",
    tipo_msg_vd: "0",
    tipo_msg_vm: "0",
    azul_curta: "normal",
    amarela_curta: "normal",
    verde_curta: "normal",
    vermelha_curta: "normal",
  },
  codigo: "200",
};

describe("mapper da fonte alternativa do estado das linhas", () => {
  it("fica só com o estado de cada linha, sem alterar o texto", () => {
    expect(mapAlternativeLineStatus(REAL_RESPONSE)).toStrictEqual({
      resposta: { azul: " Ok", amarela: " Ok", verde: " Ok", vermelha: " Ok" },
      codigo: "200",
    });
  });

  it("omite as linhas sem texto", () => {
    const response = { resposta: { azul: " Ok", amarela: "", verde: 0 }, codigo: "200" };

    expect(mapAlternativeLineStatus(response).resposta).toStrictEqual({ azul: " Ok" });
  });

  it.each([null, "<html>", {}, { resposta: { azul_curta: "normal" } }])("recusa a resposta %j", (response) => {
    expect(() => mapAlternativeLineStatus(response)).toThrow("A API do Metro devolveu uma resposta inválida.");
  });
});
