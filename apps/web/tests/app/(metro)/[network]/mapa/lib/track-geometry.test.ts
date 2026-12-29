import { describe, expect, it } from "vitest";
import {
  createTrack,
  offsetCoordinate,
  pointAtDistance,
  sliceTrack,
  trackLength,
  type Coordinate,
} from "@/app/(metro)/[network]/mapa/lib/track-geometry";

// Um "L" no equador: 1113,2 m para leste e depois 1113,2 m para norte.
const CORNER: Coordinate = [0.01, 0];
const POINTS: Coordinate[] = [[0, 0], CORNER, [0.01, 0.01]];
const SEGMENT_METERS = 1_113.2;

describe("createTrack", () => {
  const track = createTrack(POINTS, { start: POINTS[0], corner: CORNER, end: POINTS[2] });

  it("acumula a distância ao longo do traçado e das paragens", () => {
    expect(trackLength(track)).toBeCloseTo(2 * SEGMENT_METERS, 0);
    expect(track.stopDistances.start).toBe(0);
    expect(track.stopDistances.corner).toBeCloseTo(SEGMENT_METERS, 0);
    expect(track.stopDistances.end).toBeCloseTo(2 * SEGMENT_METERS, 0);
  });

  it("recusa uma paragem que não é um vértice", () => {
    expect(() => createTrack(POINTS, { outside: [0.005, 0.005] })).toThrow("outside");
  });
});

describe("pointAtDistance", () => {
  const track = createTrack(POINTS, {});

  it("interpola a posição e o rumo de cada segmento", () => {
    const eastbound = pointAtDistance(track, SEGMENT_METERS / 2);
    expect(eastbound.coordinate[0]).toBeCloseTo(0.005, 6);
    expect(eastbound.coordinate[1]).toBe(0);
    expect(eastbound.bearing).toBeCloseTo(90, 3);

    const northbound = pointAtDistance(track, SEGMENT_METERS * 1.5);
    expect(northbound.coordinate[1]).toBeCloseTo(0.005, 6);
    expect(northbound.bearing).toBeCloseTo(0, 3);
  });

  it("fica nos extremos para distâncias fora do traçado", () => {
    expect(pointAtDistance(track, -100).coordinate).toEqual(POINTS[0]);
    expect(pointAtDistance(track, 1_000_000).coordinate[1]).toBeCloseTo(0.01, 6);
  });
});

describe("sliceTrack", () => {
  const track = createTrack(POINTS, {});

  it("inclui os vértices do meio, para acompanhar as curvas", () => {
    const slice = sliceTrack(track, SEGMENT_METERS - 100, SEGMENT_METERS + 100);

    expect(slice).toHaveLength(3);
    expect(slice[1]).toEqual(CORNER);
  });

  it("fica só com os extremos num segmento direito", () => {
    expect(sliceTrack(track, 100, 200)).toHaveLength(2);
  });
});

describe("offsetCoordinate", () => {
  it("desloca segundo o rumo", () => {
    const [longitude, latitude] = offsetCoordinate([0, 0], 180, 111.32);

    expect(longitude).toBeCloseTo(0, 9);
    expect(latitude).toBeCloseTo(-0.001, 9);
  });
});
