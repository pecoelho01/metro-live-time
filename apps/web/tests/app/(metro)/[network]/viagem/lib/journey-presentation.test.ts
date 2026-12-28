import { describe, expect, it } from "vitest";
import { findJourneyPath, type JourneySegment } from "@/app/(metro)/[network]/viagem/lib/journey-planner";
import { buildRenderedSegments, formatTime } from "@/app/(metro)/[network]/viagem/lib/journey-presentation";
import { getNetworkById } from "@/app/lib/metro/config";
import type { NetworkConfig } from "@/app/lib/metro/types";

const lisbon = getNetworkById("lisbon");
const porto = getNetworkById("porto");

function journeyBetween(network: NetworkConfig, originName: string, destinationName: string): JourneySegment[] {
  const origin = network.stations.find((station) => station.name === originName)!;
  const destination = network.stations.find((station) => station.name === destinationName)!;
  return findJourneyPath(origin, destination, network)!;
}

// Janeiro em Lisboa (UTC+0). Os terminais têm partidas das 06:30 à 01:05, com 105 s entre estações.
function at(time: string): Date {
  return new Date(`2026-01-15T${time}:00Z`);
}

const lisbonJourney = journeyBetween(lisbon, "Marquês de Pombal", "Oriente");
const portoJourney = journeyBetween(porto, "Trindade", "Aeroporto");

describe("troços segundo o horário", () => {
  it.each([
    ["Lisboa", lisbon, lisbonJourney],
    ["Porto", porto, portoJourney],
  ])("não inventa esperas curtas com o metro fechado (%s)", (_name, network, journey) => {
    for (const time of ["02:30", "03:00", "06:00"]) {
      const [firstSegment] = buildRenderedSegments(journey, {}, network, at(time));
      const headwaySeconds = network.lineHeadwayMinutes[firstSegment.segment.line] * 60;

      expect(firstSegment.hasTrain).toBe(false);
      expect(firstSegment.waits.filter((wait) => wait <= headwaySeconds)).toEqual([]);
    }
  });

  it.each([
    ["Lisboa", lisbon, lisbonJourney, "06:28"],
    ["Porto", porto, portoJourney, "06:35"],
  ])("apresenta a espera pelo primeiro comboio quando cabe no intervalo (%s)", (_name, network, journey, time) => {
    const [firstSegment] = buildRenderedSegments(journey, {}, network, at(time));

    expect(firstSegment.hasTrain).toBe(true);
    expect(firstSegment.waits[0]).toBe(225);
  });

  it.each([
    ["Lisboa", lisbon, lisbonJourney, "00:55", [165, 585]],
    ["Porto", porto, portoJourney, "00:30", [525, 1725]],
  ])("mostra só os comboios que restam depois da meia-noite (%s)", (_name, network, journey, time, waits) => {
    const [firstSegment] = buildRenderedSegments(journey, {}, network, at(time));

    expect(firstSegment.hasTrain).toBe(true);
    expect(firstSegment.waits).toEqual(waits);
  });

  it("marca o transbordo que já não tem comboio em Lisboa", () => {
    const segments = buildRenderedSegments(lisbonJourney, {}, lisbon, at("00:55"));

    expect(segments.map((segment) => segment.hasTrain)).toEqual([true, false]);
    expect(segments[1].waits).toEqual([]);
  });

  it("marca o transbordo que já não tem comboio no Porto", () => {
    const journey = journeyBetween(porto, "Santo Ovidio", "Aeroporto");
    const segments = buildRenderedSegments(journey, {}, porto, at("00:50"));

    expect(segments.map((segment) => segment.hasTrain)).toEqual([true, false]);
  });

  it("aceita de manhã uma espera de transbordo superior ao intervalo", () => {
    // Santo Ovídio até à Trindade pela linha D e depois a linha B, que só chega à Trindade às 07:22:30.
    const journey = [journeyBetween(porto, "Santo Ovidio", "Trindade")[0], { line: "B", codes: ["P5726", "P5699"] }];
    const [, transfer] = buildRenderedSegments(journey, {}, porto, at("06:30"));

    expect(transfer.hasTrain).toBe(true);
    expect(transfer.waits[0]).toBe(2070);
  });

  it("mostra a espera longa pelo primeiro comboio quando o metro já abriu", () => {
    // O primeiro comboio da linha B neste sentido chega à Trindade às 07:22:30.
    const journey = [{ line: "B", codes: ["P5726", "P5699"] }];
    const [beforeOpening] = buildRenderedSegments(journey, {}, porto, at("06:29"));
    const [afterOpening] = buildRenderedSegments(journey, {}, porto, at("06:30"));

    expect(beforeOpening.hasTrain).toBe(false);
    expect(afterOpening.hasTrain).toBe(true);
    expect(afterOpening.waits[0]).toBe(3150);
  });

  it("não prolonga até à abertura uma viagem iniciada com tempos reais de madrugada", () => {
    const segments = buildRenderedSegments(lisbonJourney, { 0: [60] }, lisbon, at("03:00"));

    expect(segments.map((segment) => segment.hasTrain)).toEqual([true, false]);
  });

  it("dá prioridade aos tempos reais fora do horário", () => {
    const [firstSegment] = buildRenderedSegments(lisbonJourney, { 0: [60, 400] }, lisbon, at("03:00"));

    expect(firstSegment.hasTrain).toBe(true);
    expect(firstSegment.waits).toEqual([60, 400]);
    expect(firstSegment.departure).toEqual(at("03:01"));
  });
});

describe("hora de Lisboa", () => {
  it("não depende do fuso do processo, no verão", () => {
    const previousTimezone = process.env.TZ;
    process.env.TZ = "America/New_York";

    try {
      // 03:00 em Lisboa.
      const [firstSegment] = buildRenderedSegments(lisbonJourney, {}, lisbon, new Date("2026-07-15T02:00:00Z"));

      expect(firstSegment.hasTrain).toBe(false);
      expect(formatTime(new Date("2026-07-15T11:00:00Z"))).toBe("12:00");
    } finally {
      if (previousTimezone === undefined) {
        delete process.env.TZ;
      } else {
        process.env.TZ = previousTimezone;
      }
    }
  });
});
