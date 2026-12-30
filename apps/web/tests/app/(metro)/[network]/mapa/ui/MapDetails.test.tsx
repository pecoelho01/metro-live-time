// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { liveTrainsFromPayload } from "@/app/(metro)/[network]/mapa/lib/live-map";
import { TrainDetails } from "@/app/(metro)/[network]/mapa/ui/MapDetails";
import { getNetworkById } from "@/app/lib/metro/config";

const network = getNetworkById("lisbon");
const NOW = new Date("2026-01-15T12:00:00Z").getTime();
const [train] = liveTrainsFromPayload(
  { resposta: [{ stop_id: "MP", linha: "Amarela", destino: "OD", comboio: "1A", tempoChegada1: 60 }] },
  network,
  { fetchedAt: NOW },
);

function renderDetails(missingSince: number | null) {
  render(<TrainDetails train={{ ...train, missingSince }} network={network} now={NOW} onClose={() => {}} />);
}

afterEach(cleanup);

describe("detalhes do comboio", () => {
  it("com dados, a região de estado está presente e vazia", () => {
    renderDetails(null);

    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("avisa quando faltam dados recentes do comboio", () => {
    renderDetails(NOW);

    expect(screen.getByRole("status").textContent).toBe("Sem dados recentes deste comboio.");
  });
});
