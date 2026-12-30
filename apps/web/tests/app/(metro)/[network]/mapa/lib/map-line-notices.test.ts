import { describe, expect, it } from "vitest";
import { mapLineNotices } from "@/app/(metro)/[network]/mapa/lib/map-line-notices";

const UNKNOWN_STATUS_NOTICE = { title: "Estado das linhas desconhecido", detail: "Não foi possível consultar o estado atual." };
const INTERRUPTED = "Circulação interrompida";

function lisbonLines(statuses: Partial<Record<"Azul" | "Amarela" | "Verde" | "Vermelha", string>> = {}) {
  const allStatuses = { Azul: " Ok", Amarela: " Ok", Verde: " Ok", Vermelha: " Ok", ...statuses };
  return Object.entries(allStatuses).map(([line, value]) => ({ line, value }));
}

function notices(statuses?: Parameters<typeof lisbonLines>[0], { error = false } = {}) {
  return mapLineNotices({ lines: lisbonLines(statuses), loading: false, error });
}

describe("avisos do estado das linhas no mapa", () => {
  it("não avisa enquanto carrega sem dados anteriores", () => {
    expect(mapLineNotices({ lines: [], loading: true, error: false })).toEqual([]);
  });

  it("não avisa com a circulação normal", () => {
    expect(notices()).toEqual([]);
  });

  it.each([
    ["atrasos", { Amarela: "Circulação com atrasos" }, "Circulação com atrasos", "Linha Amarela"],
    ["uma interrupção", { Verde: INTERRUPTED }, INTERRUPTED, "Linha Verde"],
    ["duas interrupções", { Azul: INTERRUPTED, Verde: "Serviço encerrado" }, INTERRUPTED, "Linhas Azul e Verde"],
    ["um texto não reconhecido", { Azul: "Comboios especiais", Vermelha: "Comboios especiais" }, "Comboios especiais",
      "Linhas Azul e Vermelha"],
    ["uma linha sem dados", { Verde: "" }, "Estado desconhecido", "Linha Verde"],
  ])("avisa de %s", (_description, statuses, title, detail) => {
    expect(notices(statuses)).toEqual([{ title, detail }]);
  });

  it("ordena as interrompidas, as outras perturbações e as desconhecidas", () => {
    expect(notices({ Azul: "", Amarela: "Atrasos", Vermelha: INTERRUPTED })).toEqual([
      { title: INTERRUPTED, detail: "Linha Vermelha" },
      { title: "Circulação com atrasos", detail: "Linha Amarela" },
      { title: "Estado desconhecido", detail: "Linha Azul" },
    ]);
  });

  it.each([false, true])("sem dados nenhuns diz que o estado é desconhecido (erro: %s)", (error) => {
    expect(mapLineNotices({ lines: [], loading: false, error })).toEqual([UNKNOWN_STATUS_NOTICE]);
  });

  it("com erro, identifica as perturbações como o último estado conhecido", () => {
    expect(notices({ Verde: INTERRUPTED }, { error: true })).toEqual([
      { title: "Último estado conhecido das linhas" },
      { title: INTERRUPTED, detail: "Linha Verde" },
    ]);
  });

  it("com erro e um último estado normal, diz que está por atualizar", () => {
    expect(notices({}, { error: true })).toEqual([
      { title: "Estado das linhas por atualizar", detail: "No último estado conhecido não havia perturbações." },
    ]);
  });

  it("com erro e linhas sem dados, não afirma que não havia perturbações", () => {
    expect(notices({ Verde: "" }, { error: true })).toEqual([
      { title: "Último estado conhecido das linhas" },
      { title: "Estado desconhecido", detail: "Linha Verde" },
    ]);
  });
});
