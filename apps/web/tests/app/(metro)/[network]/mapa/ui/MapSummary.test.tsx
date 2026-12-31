// @vitest-environment jsdom

import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LiveDataStatus } from "@/app/(metro)/[network]/mapa/lib/live-data-status";
import { MapSummary } from "@/app/(metro)/[network]/mapa/ui/MapSummary";
import { getNetworkById } from "@/app/lib/metro/config";

vi.mock("@/app/(metro)/[network]/mapa/ui/ElevatorStatisticsCard", () => ({ ElevatorStatisticsCard: () => null }));
vi.mock("@/app/lib/metro/lisbon/timetable-data", () => import("../../../../../helpers/regular-timetable"));

interface SummaryOptions {
  selectedLine?: string;
  networkId?: "lisbon" | "porto";
}

function renderSummary(status: LiveDataStatus, { selectedLine = "all", networkId = "lisbon" }: SummaryOptions = {}) {
  const { container } = render(
    <MapSummary
      network={getNetworkById(networkId)}
      trainCount={7}
      selectedLine={selectedLine}
      status={status}
      updatedAt={new Date("2026-01-15T12:00:00Z")}
      isOpen
      onToggle={() => {}}
    />,
  );
  return container.querySelector(".map-live-dot");
}

function frequencies() {
  return Array.from(document.querySelectorAll(".map-frequency-pill strong"), (value) => value.textContent);
}

beforeEach(() => {
  // Dia útil ao meio-dia: as frequências de Lisboa vêm do horário e dependem da hora.
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
  vi.setSystemTime(new Date("2026-01-15T12:00:00Z"));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("resumo do mapa", () => {
  it("só em tempo real mostra o ponto verde", () => {
    expect(renderSummary("live")?.classList.contains("map-live-dot--off")).toBe(false);
  });

  it.each<LiveDataStatus>(["loading", "empty", "closed", "stale", "expired", "unavailable"])("em %s o ponto fica vazio", (status) => {
    expect(renderSummary(status)?.classList.contains("map-live-dot--off")).toBe(true);
  });

  it.each<LiveDataStatus>(["loading", "expired", "unavailable"])("em %s não mostra um número de comboios", (status) => {
    renderSummary(status);

    expect(screen.getByRole("button").textContent).toContain("–comboios");
  });

  it("com uma linha escolhida diz de que linha são os comboios", () => {
    renderSummary("live", { selectedLine: "Azul" });

    expect(screen.getByRole("button").textContent).toContain("7comboios na Azul");
  });

  it("com dados mostra o número e as frequências em minutos", () => {
    renderSummary("stale");

    expect(screen.getByRole("button").textContent).toContain("7comboios");
    expect(frequencies()).toEqual(["7 min", "7 min", "9 min", "10 min"]);
  });

  it.each([
    ["com o metro fechado", "closed", "2026-01-15T12:00:00Z"],
    ["antes da abertura", "loading", "2026-01-15T06:15:00Z"],
    ["depois do último comboio, com a API a falhar", "unavailable", "2026-01-15T01:45:00Z"],
    ["numa hora sem comboios", "unavailable", "2026-01-15T02:15:00Z"],
  ] as const)("%s, Lisboa não mostra frequências", (_when, status, instant) => {
    vi.setSystemTime(new Date(instant));

    renderSummary(status);

    expect(frequencies()).toEqual(["–", "–", "–", "–"]);
  });

  it("atualiza a frequência com o passar do tempo", () => {
    vi.setSystemTime(new Date("2026-01-15T01:05:00Z"));
    renderSummary("unavailable");
    expect(frequencies()).toEqual(["7 min", "7 min", "9 min", "10 min"]);

    act(() => vi.advanceTimersByTime(40 * 60_000));

    expect(frequencies()).toEqual(["–", "–", "–", "–"]);
  });

  it("ao fim de semana usa o outro horário", () => {
    vi.setSystemTime(new Date("2026-01-17T12:00:00Z"));

    renderSummary("live");

    expect(frequencies()).toEqual(["15 min", "15 min", "15 min", "15 min"]);
  });

  it("no Porto mostra o intervalo de cada linha, a qualquer hora", () => {
    vi.setSystemTime(new Date("2026-01-15T04:00:00Z"));
    const porto = getNetworkById("porto");

    renderSummary("closed", { networkId: "porto" });

    expect(frequencies()).toEqual(porto.statusLines.map((line) => `${porto.lineHeadwayMinutes[line]} min`));
  });
});
