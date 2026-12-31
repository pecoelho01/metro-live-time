// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { liveTrainsFromPayload } from "@/app/(metro)/[network]/mapa/lib/live-map";
import { stationTimes, type StationTimes } from "@/app/(metro)/[network]/mapa/lib/station-times";
import { StationDetails, TrainDetails } from "@/app/(metro)/[network]/mapa/ui/MapDetails";
import { getNetworkById } from "@/app/lib/metro/config";

vi.mock("next/link", () => ({ default: ({ children }: { children: React.ReactNode }) => <a>{children}</a> }));

const network = getNetworkById("lisbon");
const noon = new Date("2026-01-15T12:00:00Z").getTime();
const marquesDePombal = network.stations.find((station) => station.code === "MP")!;
const payload = {
  resposta: [{ stop_id: "MP", linha: "Amarela", destino: "OD", tempoChegada1: "89", tempoChegada2: "389" }],
};

function renderStation(times: StationTimes | null, liveNotice: string | null = null, onDismissNotice: (() => void) | null = null) {
  return render(
    <StationDetails
      station={marquesDePombal}
      network={network}
      times={times}
      liveNotice={liveNotice}
      onDismissNotice={onDismissNotice}
      onClose={() => {}}
    />,
  );
}

function renderTrain(stationCode: string, seconds: number, { elapsedSeconds = 0, liveNotice = "", missingSince = null as number | null } = {}) {
  const resposta = [{ stop_id: stationCode, linha: "Amarela", destino: "OD", comboio: "1A", tempoChegada1: seconds }];
  const [train] = liveTrainsFromPayload({ resposta }, network, { fetchedAt: noon });
  render(
    <TrainDetails
      train={{ ...train, missingSince }}
      network={network}
      now={noon + elapsedSeconds * 1_000}
      liveNotice={liveNotice}
      onClose={() => {}}
    />,
  );
  return screen.getByRole("complementary", { name: "Detalhes do metro" });
}

afterEach(cleanup);

describe("cartão da estação no mapa", () => {
  it("mostra a partida seguinte de cada sentido e assinala as estimadas, sem anunciar os tempos", () => {
    const times = stationTimes(payload, marquesDePombal, network, { fetchedAt: noon, now: noon });
    const { container } = renderStation(times);

    expect(screen.getByRole("list", { name: "Linhas" }).textContent).toContain("1m 29sdepois 6m 29s");
    expect(screen.getAllByText("Estimado")).toHaveLength(3);
    expect(container.querySelector("[aria-live], [role='status']")).toBeNull();
  });

  it.each([
    [null, "A consultar os próximos metros…"],
    [{ isClosed: true } as const, "Metro encerrado."],
    [{ isClosed: false, lines: [] as never[] } as const, "Sem tempos disponíveis para esta estação neste momento."],
  ])("explica quando não há tempos (%j)", (times, message) => {
    renderStation(times);

    expect(screen.getByText(message)).toBeDefined();
  });

  it("com o metro encerrado não fala de tempos estimados", () => {
    renderStation({ isClosed: true }, "Sem tempo real. Tempos estimados pelo horário.");

    expect(screen.queryByText(/Tempos estimados/)).toBeNull();
  });

  it("mostra o aviso de dados antigos e o de comboio indisponível", () => {
    renderStation(null, "Sem tempo real. Tempos estimados pelo horário.", () => {});

    expect(screen.getByText("Sem tempo real. Tempos estimados pelo horário.")).toBeDefined();
    expect(screen.getByText("Este comboio já não está disponível.")).toBeDefined();
    expect(screen.getByRole("button", { name: "Dispensar aviso" })).toBeDefined();
  });
});

describe("cartão do comboio no mapa", () => {
  it("em movimento mostra o tempo real da próxima paragem e assinala as estimadas", () => {
    const details = renderTrain("MP", 60);

    expect(details.textContent).toContain("Em movimentoPróxima: Marquês de Pombal1m 00s");
    expect(screen.getByRole("list", { name: "Paragens seguintes" }).textContent).toContain("Picoascerca de 3 minEstimado");
    // Só anuncia a falta de dados, nunca os tempos.
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("parado numa estação diz qual é e, só com estimativas, assinala-as uma vez", () => {
    expect(renderTrain("MP", 0).textContent).toContain("Na estação Marquês de Pombal");
    expect(screen.getAllByText("Estimado")).toHaveLength(1);
  });

  it("no terminal de partida diz quando parte", () => {
    expect(renderTrain("RA", 8).textContent).toContain("No terminal Rato · Partida em 8s");
  });

  it("no terminal de destino diz que a viagem acabou", () => {
    const details = renderTrain("SR", 0, { elapsedSeconds: 130 });

    expect(details.textContent).toContain("No terminal Odivelas · Fim da viagem");
    expect(details.textContent).not.toContain("Próxima:");
  });

  it("mostra o aviso de dados antigos", () => {
    expect(renderTrain("MP", 60, { liveNotice: "Sem tempo real." }).textContent).toContain("Sem tempo real.");
  });

  it("avisa quando faltam dados recentes do comboio", () => {
    renderTrain("MP", 60, { missingSince: noon });

    expect(screen.getByRole("status").textContent).toBe("Sem dados recentes deste comboio.");
  });
});
