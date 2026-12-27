import { describe, expect, it } from "vitest";
import { findJourneyPath, journeyDirection } from "@/app/(metro)/[network]/viagem/lib/journey-planner";
import { getNetworkById } from "@/app/lib/metro/config";

describe("planeador de viagens", () => {
  const network = getNetworkById("lisbon");

  it("encontra um percurso direto", () => {
    const origin = network.stations.find((station) => station.code === "RB")!;
    const destination = network.stations.find((station) => station.code === "SP")!;
    const segments = findJourneyPath(origin, destination, network)!;

    expect(segments).toHaveLength(1);
    expect(segments[0].line).toBe("Azul");
    expect(journeyDirection(segments[0], network)?.code).toBe("SP");
  });

  it("penaliza transbordos e devolve segmentos legíveis", () => {
    const origin = network.stations.find((station) => station.code === "AP")!;
    const destination = network.stations.find((station) => station.code === "CS")!;
    const segments = findJourneyPath(origin, destination, network)!;

    expect(segments.map((segment) => segment.line)).toEqual(["Vermelha", "Verde"]);
    expect(segments[0].codes.at(-1)).toBe(segments[1].codes[0]);
  });

  it.each([
    { from: "PA", to: "MP", line: "Azul", direction: "SP" },
    { from: "MP", to: "PA", line: "Azul", direction: "RB" },
    { from: "OL", to: "BV", line: "Vermelha", direction: "AP" },
    { from: "BV", to: "OL", line: "Vermelha", direction: "SS" },
  ])("de $from para $to indica a direção $direction", ({ from, to, line, direction }) => {
    const origin = network.stations.find((station) => station.code === from)!;
    const destination = network.stations.find((station) => station.code === to)!;
    const segments = findJourneyPath(origin, destination, network)!;

    expect(segments).toEqual([{ line, codes: [from, to] }]);
    expect(journeyDirection(segments[0], network)?.code).toBe(direction);
  });
});
