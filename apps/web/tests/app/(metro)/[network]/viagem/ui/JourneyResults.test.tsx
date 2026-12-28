// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { findJourneyPath } from "@/app/(metro)/[network]/viagem/lib/journey-planner";
import type { JourneyResult } from "@/app/(metro)/[network]/viagem/lib/types";
import { JourneyResults } from "@/app/(metro)/[network]/viagem/ui/JourneyResults";
import { getNetworkById } from "@/app/lib/metro/config";
import type { NetworkConfig } from "@/app/lib/metro/types";

vi.mock("@/app/(metro)/[network]/viagem/hooks/useSegmentLiveWaits", () => ({
  useSegmentLiveWaits: () => ({}),
}));

const lisbon = getNetworkById("lisbon");
const porto = getNetworkById("porto");

function journeyResult(network: NetworkConfig, originName: string, destinationName: string): JourneyResult {
  const origin = network.stations.find((station) => station.name === originName)!;
  const destination = network.stations.find((station) => station.name === destinationName)!;

  return {
    origin,
    destination,
    place: {
      type: "station",
      label: destinationName,
      name: destinationName,
      secondaryLabel: "",
      placeType: "station",
      source: "local",
      coordinates: network.coordinates[destination.code],
    },
    segments: findJourneyPath(origin, destination, network)!,
    walkingDistance: 80,
    recommendedExit: null,
  };
}

/** Janeiro em Lisboa (UTC+0). */
function renderAt(time: string, network: NetworkConfig, result: JourneyResult) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`2026-01-15T${time}:00Z`));
  return render(<JourneyResults result={result} network={network} />);
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function expectNoTimes(container: HTMLElement) {
  expect(container.querySelector("time")).toBeNull();
  expect(screen.queryByText("Próximos metros")).toBeNull();
  expect(screen.queryByText(/tempos estimados/)).toBeNull();
  expect(container.querySelector(".journey-summary__meta strong")?.textContent).not.toMatch(/\d/);
}

describe("aviso de falta de comboios", () => {
  it.each([
    ["Lisboa", lisbon, "Marquês de Pombal", "Oriente"],
    ["Porto", porto, "Trindade", "Aeroporto"],
  ])("diz que o metro está fechado (%s)", (_name, network, origin, destination) => {
    const { container } = renderAt("03:00", network, journeyResult(network, origin, destination));

    const notice = screen.getByRole("status");
    expect(notice.textContent).toContain("O metro está fechado");
    expect(notice.textContent).toMatch(new RegExp(`A esta hora não há comboios da linha .+, sentido .+, em ${origin}\\.`));
    expect(screen.getByText("Metro fechado")).toBeTruthy();
    expect(screen.getByText("Acessos recomendados")).toBeTruthy();
    expectNoTimes(container);
  });

  it.each([
    ["Lisboa", lisbon, "Baixa-Chiado", "Aeroporto", "01:00"],
    ["Porto", porto, "Campanha", "24 de Agosto", "01:06"],
  ])("não diz que o metro está fechado quando há outros comboios (%s)", (_name, network, origin, destination, time) => {
    const result = journeyResult(network, origin, destination);
    const { line } = result.segments[0];
    const { container } = renderAt(time, network, result);

    const notice = screen.getByRole("status");
    expect(notice.textContent).toContain(`Já não há comboios da linha ${line} neste sentido`);
    expect(notice.textContent).toMatch(new RegExp(`A esta hora, a linha ${line}, sentido .+, já não passa em ${origin}\\.`));
    expect(notice.textContent).not.toContain("fechado");
    expect(screen.getByText("Sem comboios")).toBeTruthy();
    expectNoTimes(container);
  });

  it("avisa que não há ligação quando falta o comboio do transbordo", () => {
    const { container } = renderAt("00:55", lisbon, journeyResult(lisbon, "Marquês de Pombal", "Oriente"));

    const notice = screen.getByRole("status");
    expect(notice.textContent).toContain("Já não há ligação pela linha Vermelha");
    expect(notice.textContent)
      .toContain("Quando chegares a Saldanha, não há comboios da linha Vermelha, sentido Aeroporto.");
    expect(screen.getByText("Sem comboios")).toBeTruthy();
    expectNoTimes(container);
  });

  it.each([
    ["Lisboa", lisbon, "Marquês de Pombal", "Oriente"],
    ["Porto", porto, "Trindade", "Aeroporto"],
  ])("mostra a viagem com horas ao meio-dia (%s)", (_name, network, origin, destination) => {
    const { container } = renderAt("12:00", network, journeyResult(network, origin, destination));

    expect(screen.queryByRole("status")).toBeNull();
    expect(container.querySelectorAll("time").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Próximos metros").length).toBeGreaterThan(0);
    expect(screen.getByText(/tempos estimados/)).toBeTruthy();
    expect(container.querySelector(".journey-summary__meta strong")?.textContent).toMatch(/^\d+ m$/);
  });
});
