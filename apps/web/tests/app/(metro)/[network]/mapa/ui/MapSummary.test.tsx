// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LiveDataStatus } from "@/app/(metro)/[network]/mapa/lib/live-data-status";
import { MapSummary } from "@/app/(metro)/[network]/mapa/ui/MapSummary";
import { getNetworkById } from "@/app/lib/metro/config";

vi.mock("@/app/(metro)/[network]/mapa/ui/ElevatorStatisticsCard", () => ({ ElevatorStatisticsCard: () => null }));

function renderSummary(status: LiveDataStatus, selectedLine = "all") {
  const { container } = render(
    <MapSummary
      network={getNetworkById("lisbon")}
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

afterEach(cleanup);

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
    renderSummary("live", "Azul");

    expect(screen.getByRole("button").textContent).toContain("7comboios na Azul");
  });

  it("com dados mostra o número e as frequências em minutos", () => {
    renderSummary("stale");

    expect(screen.getByRole("button").textContent).toContain("7comboios");
    expect(screen.getAllByText(/^\d+ min$/)).toHaveLength(4);
  });
});
