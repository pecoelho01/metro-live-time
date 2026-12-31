import { describe, expect, it, vi } from "vitest";
import { findJourneyPath, type JourneySegment } from "@/app/(metro)/[network]/viagem/lib/journey-planner";
import { buildRenderedSegments, formatTime } from "@/app/(metro)/[network]/viagem/lib/journey-presentation";
import { getNetworkById } from "@/app/lib/metro/config";
import type { NetworkConfig } from "@/app/lib/metro/types";

vi.mock("@/app/lib/metro/lisbon/timetable-data", () => import("../../../../../helpers/regular-timetable"));

const lisbon = getNetworkById("lisbon");
const porto = getNetworkById("porto");
const JOURNEY_START = new Date("2026-01-15T10:00:00Z");
// Aeroporto → Alameda pela Vermelha e Alameda → Cais do Sodré pela Verde.
const RED_SEGMENT = { line: "Vermelha", codes: ["AP", "EN", "MO", "OR", "CR", "OS", "CH", "BV", "OL", "AM"] };
const GREEN_SEGMENT = { line: "Verde", codes: ["AM", "AR", "AN", "IN", "MM", "RO", "BC", "CS"] };
const RED_WAIT_SECONDS = 60;
// 60 s de espera, 9 ligações de 105 s e 240 s de transbordo.
const GREEN_PLATFORM_ARRIVAL_SECONDS = 1_245;
// O passageiro chega ao cais às 10:20:45 e o comboio seguinte do horário passa às 10:23:45.
const GREEN_ESTIMATED_WAIT_SECONDS = 180;

function renderTransferJourney(greenWaits: number[]) {
  const liveWaits = { 0: [RED_WAIT_SECONDS, 360], 1: greenWaits };
  return buildRenderedSegments([RED_SEGMENT, GREEN_SEGMENT], liveWaits, lisbon, JOURNEY_START);
}

function secondsFromStart(date: Date) {
  return (date.getTime() - JOURNEY_START.getTime()) / 1_000;
}

describe("troços apresentados de uma viagem", () => {
  it("o primeiro troço usa o primeiro comboio em tempo real", () => {
    const [redLeg] = renderTransferJourney([]);

    expect(redLeg.liveWaits).toEqual([RED_WAIT_SECONDS, 360]);
    expect(secondsFromStart(redLeg.departure)).toBe(RED_WAIT_SECONDS);
  });

  it("depois do transbordo ignora os comboios que partem antes da chegada ao cais", () => {
    const [, greenLeg] = renderTransferJourney([60, 1_244, 1_345, 1_885]);

    expect(greenLeg.liveWaits).toEqual([100, 640]);
    expect(secondsFromStart(greenLeg.departure)).toBe(1_345);
  });

  it("aceita um comboio que parte exatamente à chegada ao cais", () => {
    const [, greenLeg] = renderTransferJourney([GREEN_PLATFORM_ARRIVAL_SECONDS]);

    expect(greenLeg.liveWaits).toEqual([0]);
    expect(secondsFromStart(greenLeg.departure)).toBe(GREEN_PLATFORM_ARRIVAL_SECONDS);
  });

  it("estima a espera quando todos os comboios conhecidos já partiram", () => {
    const [, greenLeg] = renderTransferJourney([60, 600, 1_140]);

    expect(greenLeg.liveWaits).toEqual([]);
    expect(secondsFromStart(greenLeg.departure))
      .toBe(GREEN_PLATFORM_ARRIVAL_SECONDS + GREEN_ESTIMATED_WAIT_SECONDS);
  });

  it("no Porto usa a estimativa do horário", () => {
    const segment = { line: "D", codes: porto.lineRoutes.D.slice(1, 4) };

    const [leg] = buildRenderedSegments([segment], {}, porto, JOURNEY_START);

    expect(leg.liveWaits).toEqual([]);
    expect(secondsFromStart(leg.departure)).toBe(105);
  });
});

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

  it("não propõe um comboio que fica no Campo Grande a quem segue para Odivelas", () => {
    const toOdivelas = journeyBetween(lisbon, "Marquês de Pombal", "Odivelas");
    const toCampoGrande = journeyBetween(lisbon, "Marquês de Pombal", "Campo Grande");

    // O primeiro comboio, daqui a 45 s, só vai até ao Campo Grande.
    expect(buildRenderedSegments(toOdivelas, {}, lisbon, at("10:00"))[0].waits).toEqual([105, 525, 945]);
    expect(buildRenderedSegments(toCampoGrande, {}, lisbon, at("10:00"))[0].waits).toEqual([45, 105, 465]);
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

  it("não usa no transbordo um comboio real que parte antes da chegada, já sem comboios no horário", () => {
    const segments = buildRenderedSegments(lisbonJourney, { 0: [165, 585], 1: [60, 480] }, lisbon, at("00:55"));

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
