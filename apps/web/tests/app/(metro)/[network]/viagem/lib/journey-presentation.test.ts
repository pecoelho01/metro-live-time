import { describe, expect, it } from "vitest";
import { buildRenderedSegments } from "@/app/(metro)/[network]/viagem/lib/journey-presentation";
import { getNetworkById } from "@/app/lib/metro/config";

const lisbon = getNetworkById("lisbon");
const porto = getNetworkById("porto");
const JOURNEY_START = new Date("2026-01-15T10:00:00Z");
// Aeroporto → Alameda pela Vermelha e Alameda → Cais do Sodré pela Verde.
const RED_SEGMENT = { line: "Vermelha", codes: ["AP", "EN", "MO", "OR", "CR", "OS", "CH", "BV", "OL", "AM"] };
const GREEN_SEGMENT = { line: "Verde", codes: ["AM", "AR", "AN", "IN", "MM", "RO", "BC", "CS"] };
const RED_WAIT_SECONDS = 60;
// 60 s de espera, 9 ligações de 105 s e 240 s de transbordo.
const GREEN_PLATFORM_ARRIVAL_SECONDS = 1_245;
const GREEN_ESTIMATED_WAIT_SECONDS = 270;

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

  it("no Porto usa a estimativa", () => {
    const segment = { line: "D", codes: porto.lineRoutes.D.slice(0, 3) };

    const [leg] = buildRenderedSegments([segment], {}, porto, JOURNEY_START);

    expect(leg.liveWaits).toEqual([]);
    expect(secondsFromStart(leg.departure)).toBe(porto.lineHeadwayMinutes.D * 30);
  });
});
