import { describe, expect, it } from "vitest";
import { formatLineStatus, isLineDisrupted, parseLisbonStatus } from "@/app/(metro)/[network]/lib/status-utils";

describe("estado das linhas de Lisboa", () => {
  it.each([null, {}, { resposta: "Indisponível" }, { resposta: { azul: "" } }])("recusa a resposta %j", (payload) => {
    expect(() => parseLisbonStatus(payload)).toThrow("Resposta de estado inválida.");
  });

  it("deixa sem valor uma linha em falta ou que não é texto", () => {
    expect(parseLisbonStatus({ resposta: { azul: " Ok", amarela: 1 } })).toEqual([
      { line: "Azul", value: " Ok" },
      { line: "Amarela", value: "" },
      { line: "Verde", value: "" },
      { line: "Vermelha", value: "" },
    ]);
  });

  it("apresenta uma linha sem estado como \"Sem dados\" e sem perturbação", () => {
    expect(formatLineStatus("")).toBe("Sem dados");
    expect(isLineDisrupted("")).toBe(false);
    expect(isLineDisrupted(" Ok")).toBe(false);
    expect(isLineDisrupted("Circulação interrompida")).toBe(true);
  });
});
