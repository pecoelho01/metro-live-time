import { describe, expect, it } from "vitest";
import {
  liveTrainProgress,
  liveTrainTrackPosition,
  type LiveTrain,
} from "@/app/(metro)/[network]/mapa/lib/live-map";
import { createTrack, type Coordinate } from "@/app/(metro)/[network]/mapa/lib/track-geometry";

const NOW = 1_000_000;
const POINTS: Coordinate[] = [[0, 0], [0.01, 0], [0.02, 0]];
const TRACK = createTrack(POINTS, { A: POINTS[0], B: POINTS[1], C: POINTS[2] });

function train(overrides: Partial<LiveTrain>): LiveTrain {
  return {
    id: "1",
    vehicleId: "1",
    line: "Azul",
    route: ["A", "B", "C"],
    direction: "C",
    directionSign: 1,
    destinationCode: "C",
    stationCode: "B",
    anchorStationIndex: 1,
    anchorArrivalAt: NOW,
    seconds: 0,
    predictions: [],
    correction: null,
    missingSince: null,
    oppositeSince: null,
    ...overrides,
  };
}

describe("liveTrainTrackPosition", () => {
  it("põe um comboio parado na paragem da estação", () => {
    expect(liveTrainTrackPosition(train({}), TRACK, NOW)).toEqual({ distance: TRACK.stopDistances.B, direction: 1 });
    expect(liveTrainProgress(train({}), NOW)).toMatchObject({ fromIndex: 1, stopped: true });
  });

  it("avança no sentido do traçado entre estações", () => {
    // Faltam 52,5 dos 105 s entre estações.
    const arriving = train({ anchorArrivalAt: NOW + 52_500 });

    const position = liveTrainTrackPosition(arriving, TRACK, NOW);

    expect(position?.distance).toBeCloseTo(TRACK.stopDistances.B / 2, 3);
    expect(position?.direction).toBe(1);
  });

  it("recua no sentido contrário", () => {
    const returning = train({ directionSign: -1, anchorArrivalAt: NOW + 52_500 });

    const position = liveTrainTrackPosition(returning, TRACK, NOW);

    expect(position?.distance).toBeCloseTo((TRACK.stopDistances.B + TRACK.stopDistances.C) / 2, 3);
    expect(position?.direction).toBe(-1);
  });

  it("não tem posição quando a paragem não está no traçado", () => {
    expect(liveTrainTrackPosition(train({ route: ["A", "Z", "C"] }), TRACK, NOW)).toBeNull();
  });
});
