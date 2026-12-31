// @vitest-environment jsdom

import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createJourney } from "@/app/(metro)/[network]/viagem/lib/journey-service";
import type { ResolvedDestinationSuggestion } from "@/app/(metro)/[network]/viagem/lib/types";
import { JourneyResults } from "@/app/(metro)/[network]/viagem/ui/JourneyResults";
import { getNetworkById } from "@/app/lib/metro/config";
import type { NetworkConfig } from "@/app/lib/metro/types";

vi.mock("@/app/lib/metro/lisbon/timetable-data", () => import("../../../../../helpers/regular-timetable"));

beforeEach(() => {
  // Meio-dia em Lisboa: o resultado não pode depender da hora a que os testes correm.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-01-15T12:00:00Z"));
  vi.stubGlobal("fetch", vi.fn(async () => new Response("[]")));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function stationNamed(network: NetworkConfig, name: string) {
  return network.stations.find((station) => station.name === name)!;
}

async function renderJourney(network: NetworkConfig, originName: string, destination: ResolvedDestinationSuggestion) {
  const result = await createJourney(stationNamed(network, originName), destination, network);
  return render(<JourneyResults result={result} network={network} />);
}

const cacilhas: ResolvedDestinationSuggestion = {
  type: "place",
  label: "Cacilhas",
  name: "Cacilhas",
  secondaryLabel: "Almada",
  placeType: "transit_station",
  source: "google",
  coordinates: [38.6877, -9.1485],
};

const caboDaRoca: ResolvedDestinationSuggestion = {
  ...cacilhas,
  label: "Cabo da Roca",
  name: "Cabo da Roca",
  secondaryLabel: "Colares",
  coordinates: [38.7804, -9.4989],
};

function stationDestination(network: NetworkConfig, name: string): ResolvedDestinationSuggestion {
  const station = stationNamed(network, name);
  return {
    ...cacilhas,
    label: station.name,
    name: station.name,
    secondaryLabel: "",
    coordinates: network.coordinates[station.code]!,
  };
}

function expectFerryConnection(container: HTMLElement) {
  expect(screen.getByText("Continuar em transportes públicos")).toBeTruthy();
  expect(screen.getByText("A partir de Cais do Sodré, segue para: terminal fluvial.")).toBeTruthy();
  expect(container.querySelector(".journey-access")?.textContent).toContain("Segue para: terminal fluvial.");
  expect(container.textContent).not.toContain("a pé");
  expect(container.textContent).not.toMatch(/(?<!\d)0 m(?! de metro)/);
  expect(screen.queryByRole("link", { name: "Ver percurso pedonal no mapa" })).toBeNull();

  const link = screen.getByRole("link", { name: "Ver ligação no Google Maps" });
  const directions = new URL(link.getAttribute("href") ?? "").searchParams;
  expect(directions.get("travelmode")).toBe("transit");
  expect(directions.get("origin")).toBe(getNetworkById("lisbon").coordinates.CS?.join(","));
  expect(directions.get("destination")).toBe("38.6877,-9.1485");
}

describe("ligação depois do metro", () => {
  it("mostra a ligação a seguir aos troços e identifica a duração como só de metro", async () => {
    const { container } = await renderJourney(getNetworkById("lisbon"), "Marquês de Pombal", cacilhas);

    expect(container.querySelectorAll(".journey-leg").length).toBeGreaterThan(0);
    expect(screen.getByText(/^\d+ m de metro$/)).toBeTruthy();
    expect(screen.getByText("Não inclui a ligação seguinte")).toBeTruthy();
    expectFerryConnection(container);
  });

  it("não mostra duração quando a origem já é a interface", async () => {
    const { container } = await renderJourney(getNetworkById("lisbon"), "Cais do Sodré", cacilhas);

    expect(container.querySelectorAll(".journey-leg")).toHaveLength(0);
    expect(screen.getByText("Sem troço de metro")).toBeTruthy();
    expect(screen.getByText("A ligação parte de Cais do Sodré")).toBeTruthy();
    expect(container.querySelector(".journey-summary__meta")?.textContent).not.toMatch(/\d/);
    expectFerryConnection(container);
  });
});

describe("viagens só de metro", () => {
  it.each([
    { networkId: "lisbon" as const, originName: "Marquês de Pombal", destinationName: "Odivelas" },
    { networkId: "porto" as const, originName: "Trindade", destinationName: "Bolhao" },
  ])("mantém o percurso pedonal em $networkId", async ({ networkId, originName, destinationName }) => {
    const network = getNetworkById(networkId);

    await renderJourney(network, originName, stationDestination(network, destinationName));

    expect(screen.getByText(/a pé até ao destino/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Ver percurso pedonal no mapa" })).toBeTruthy();
    expect(screen.queryByText("Continuar em transportes públicos")).toBeNull();
  });

  it("sugere ir a pé quando a origem já é a estação mais conveniente", async () => {
    const lisbon = getNetworkById("lisbon");

    const { container } = await renderJourney(
      lisbon,
      "Marquês de Pombal",
      stationDestination(lisbon, "Marquês de Pombal"),
    );

    expect(container.querySelectorAll(".journey-leg")).toHaveLength(0);
    expect(screen.getByText("Já estás na estação mais conveniente: Marquês de Pombal")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Ver percurso pedonal no mapa" })).toBeTruthy();
    expect(screen.queryByText("Sem troço de metro")).toBeNull();
    expect(screen.queryByText("Continuar em transportes públicos")).toBeNull();
  });
});

describe("destinos longe do metro sem ligação conhecida", () => {
  it.each([
    { networkId: "lisbon" as const, originName: "Marquês de Pombal", destination: caboDaRoca },
    { networkId: "porto" as const, originName: "Trindade", destination: cacilhas },
  ])("manda consultar o percurso completo em $networkId", async ({ networkId, originName, destination }) => {
    const network = getNetworkById(networkId);

    const { container } = await renderJourney(network, originName, destination);

    expect(screen.getByText("Não existe uma ligação intermédia suficientemente segura para este destino.")).toBeTruthy();
    expect(screen.queryByText("Continuar em transportes públicos")).toBeNull();
    expect(container.textContent).not.toContain("terminal fluvial");
    const link = screen.getByRole("link", { name: "Ver percurso completo no Google Maps" });
    const directions = new URL(link.getAttribute("href") ?? "").searchParams;
    const originCode = stationNamed(network, originName).code;
    expect(directions.get("travelmode")).toBe("transit");
    expect(directions.get("origin")).toBe(network.coordinates[originCode]?.join(","));
    expect(directions.get("destination")).toBe(destination.coordinates.join(","));
  });
});

const lisbon = getNetworkById("lisbon");
const porto = getNetworkById("porto");

/** Janeiro em Lisboa (UTC+0). */
function renderAt(time: string, network: NetworkConfig, originName: string, destinationName: string) {
  vi.setSystemTime(new Date(`2026-01-15T${time}:00Z`));
  return renderJourney(network, originName, stationDestination(network, destinationName));
}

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
  ])("diz que o metro está fechado (%s)", async (_name, network, origin, destination) => {
    const { container } = await renderAt("03:00", network, origin, destination);

    const notice = screen.getByRole("status");
    expect(notice.textContent).toContain("O metro está fechado");
    expect(notice.textContent).toMatch(new RegExp(`A esta hora não há comboios da linha .+, sentido .+, em ${origin}\\.`));
    expect(screen.getByText("Metro fechado")).toBeTruthy();
    expect(screen.getByText("Acessos recomendados")).toBeTruthy();
    expectNoTimes(container);
  });

  it.each([
    ["Lisboa", lisbon, "Baixa-Chiado", "Aeroporto", "01:00", "Verde"],
    ["Porto", porto, "Campanha", "24 de Agosto", "01:06", "A"],
  ])("não diz que o metro está fechado quando há outros comboios (%s)", async (_name, network, origin, destination, time, line) => {
    const { container } = await renderAt(time, network, origin, destination);

    const notice = screen.getByRole("status");
    expect(notice.textContent).toContain(`Já não há comboios da linha ${line} neste sentido`);
    expect(notice.textContent).toMatch(new RegExp(`A esta hora, a linha ${line}, sentido .+, já não passa em ${origin}\\.`));
    expect(notice.textContent).not.toContain("fechado");
    expect(screen.getByText("Sem comboios")).toBeTruthy();
    expectNoTimes(container);
  });

  it("diz que o metro está fechado ao meio-dia quando a API o indica", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ resposta: [], isClosed: true })));
    const { container } = await renderAt("12:00", lisbon, "Marquês de Pombal", "Oriente");

    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("O metro está fechado"));
    expect(screen.getByText("Metro fechado")).toBeTruthy();
    expectNoTimes(container);
  });

  it("avisa que não há ligação quando falta o comboio do transbordo", async () => {
    const { container } = await renderAt("00:55", lisbon, "Marquês de Pombal", "Oriente");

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
  ])("mostra a viagem com horas ao meio-dia (%s)", async (_name, network, origin, destination) => {
    const { container } = await renderAt("12:00", network, origin, destination);

    expect(screen.queryByRole("status")).toBeNull();
    expect(container.querySelectorAll("time").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Próximos metros").length).toBeGreaterThan(0);
    expect(screen.getByText(/tempos estimados/)).toBeTruthy();
    expect(container.querySelector(".journey-summary__meta strong")?.textContent).toMatch(/^\d+ m$/);
  });

  it("mostra só o aviso quando a viagem continuava de barco", async () => {
    vi.setSystemTime(new Date("2026-01-15T03:00:00Z"));
    const { container } = await renderJourney(lisbon, "Marquês de Pombal", cacilhas);

    expect(screen.getByRole("status").textContent).toContain("O metro está fechado");
    expect(screen.queryByText("Continuar em transportes públicos")).toBeNull();
    expect(screen.queryByText("Não inclui a ligação seguinte")).toBeNull();
    expectNoTimes(container);
  });
});
