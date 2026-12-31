import { describe, expect, it } from "vitest";
import { liveTrainsFromPayload } from "@/app/(metro)/[network]/mapa/lib/live-map";
import { EMPTY_LIVE_MAP_STATE, updateLiveMap } from "@/app/(metro)/[network]/mapa/lib/live-train-tracking";
import { trainStops } from "@/app/(metro)/[network]/mapa/lib/train-stops";
import { getNetworkById } from "@/app/lib/metro/config";

const network = getNetworkById("lisbon");
const fetchedAt = new Date("2026-01-15T12:00:00Z").getTime();

/** Comboio da Amarela para Odivelas, com as previsões indicadas em segundos. */
function train(predictions: Record<string, number>) {
  const resposta = Object.entries(predictions).map(([stop_id, tempoChegada1]) => (
    { stop_id, linha: "Amarela", destino: "OD", comboio: "1A", tempoChegada1 }
  ));
  return liveTrainsFromPayload({ resposta }, network, { fetchedAt })[0];
}

describe("próximas paragens de um comboio", () => {
  it("em movimento mostra a previsão real da próxima e estima as três seguintes", () => {
    const journey = trainStops(train({ MP: 60 }), fetchedAt);

    expect(journey).toMatchObject({ state: "moving", currentStationCode: null, departureSeconds: null });
    expect(journey?.stops).toEqual([
      { stationCode: "MP", seconds: 60, isEstimated: false },
      { stationCode: "PI", seconds: 185, isEstimated: true },
      { stationCode: "SA", seconds: 310, isEstimated: true },
      { stationCode: "CP", seconds: 435, isEstimated: true },
    ]);
  });

  it("antes da primeira previsão estima para trás e nunca passa da previsão seguinte", () => {
    const journey = trainStops(train({ MP: 60, SA: 100 }), fetchedAt);

    expect(journey?.stops.map((stop) => [stop.stationCode, stop.seconds, stop.isEstimated])).toEqual([
      ["MP", 60, false], ["PI", 100, true], ["SA", 100, false], ["CP", 225, true],
    ]);
  });

  it("começa na previsão real mais próxima, mesmo com estações mais rápidas do que as durações fixas", () => {
    const journey = trainStops(train({ MP: 30, PI: 115, SA: 200, CP: 285, EC: 370 }), fetchedAt);

    expect(journey?.stops.map((stop) => [stop.stationCode, stop.seconds])).toEqual([
      ["MP", 30], ["PI", 115], ["SA", 200], ["CP", 285],
    ]);
  });

  it("os tempos nunca diminuem de uma paragem para a seguinte", () => {
    const journey = trainStops(train({ MP: 300, PI: 320, SA: 310 }), fetchedAt);
    const seconds = journey?.stops.map((stop) => stop.seconds) ?? [];

    expect(seconds).toEqual([...seconds].sort((left, right) => left - right));
  });

  it("parado numa estação intermédia diz qual é", () => {
    const journey = trainStops(train({ MP: 0 }), fetchedAt);

    expect(journey).toMatchObject({ state: "at-station", currentStationCode: "MP" });
    expect(journey?.stops[0]).toEqual({ stationCode: "PI", seconds: 125, isEstimated: true });
  });

  it("no terminal de partida dá a partida prevista", () => {
    const journey = trainStops(train({ RA: 8 }), fetchedAt);

    expect(journey).toMatchObject({ state: "at-origin", currentStationCode: "RA", departureSeconds: 8 });
  });

  it("no terminal de destino a viagem acabou e não há paragem seguinte", () => {
    // Chega à estação seguinte ao Senhor Roubado, o terminal, 125 s depois.
    const journey = trainStops(train({ SR: 0 }), fetchedAt + 130_000);

    expect(journey).toMatchObject({ state: "finished", currentStationCode: "OD", stops: [] });
  });

  it("à espera na estação por uma correção, concorda com o marcador", () => {
    const now = fetchedAt + 10_000;
    const later = train({ MP: 15 });
    const delayed = { ...later, anchorArrivalAt: now + 15_000, predictions: [{ stationIndex: later.anchorStationIndex, arrivalAt: now + 15_000 }] };
    const before = updateLiveMap(EMPTY_LIVE_MAP_STATE, [train({ MP: 2 })], { now: fetchedAt, canGlide: true });
    const [waiting] = updateLiveMap(before, [delayed], { now, canGlide: true }).trains;

    expect(waiting.correction?.kind).toBe("wait");
    expect(trainStops(waiting, now)).toMatchObject({ state: "at-station", currentStationCode: "MP", stops: [{ stationCode: "PI" }, {}, {}, {}] });
  });

  it("com o sentido contrário por confirmar, não dá como reais as previsões antigas", () => {
    const shown = updateLiveMap(EMPTY_LIVE_MAP_STATE, [train({ MP: 60, PI: 185 })], { now: fetchedAt, canGlide: true });
    const resposta = [{ stop_id: "MP", linha: "Amarela", destino: "RA", comboio: "1A", tempoChegada1: 60 }];
    const now = fetchedAt + 10_000;
    const opposite = liveTrainsFromPayload({ resposta }, network, { fetchedAt: now });
    const [held] = updateLiveMap(shown, opposite, { now, canGlide: true }).trains;

    expect(held.directionSign).toBe(shown.trains[0].directionSign);
    expect(trainStops(held, now)?.stops[0]).toEqual({ stationCode: "MP", seconds: 50, isEstimated: true });
  });
});
