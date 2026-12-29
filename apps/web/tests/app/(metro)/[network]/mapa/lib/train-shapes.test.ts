import { describe, expect, it } from "vitest";
import { laneCoordinate, lisbonTracks } from "@/app/(metro)/[network]/mapa/lib/map-network";
import { lanePixels } from "@/app/(metro)/[network]/mapa/lib/map-style";
import { createTrack, trackLength, type Coordinate } from "@/app/(metro)/[network]/mapa/lib/track-geometry";
import { carriagePolygons, trainLane, trainScale } from "@/app/(metro)/[network]/mapa/lib/train-shapes";

// Uma linha que avança para norte: a esquerda é oeste.
const NORTHBOUND_POINTS: Coordinate[] = [[-9.15, 38.7], [-9.15, 38.73]];
const NORTHBOUND_TRACK = createTrack(NORTHBOUND_POINTS, {});
const ZOOMS = [10, 11.2, 12.5, 13.9, 14, 15.5, 18];

describe("vias dos comboios", () => {
  it("põe cada sentido à esquerda da sua marcha", () => {
    const distance = trackLength(NORTHBOUND_TRACK) / 2;

    expect(laneCoordinate(NORTHBOUND_TRACK, distance, trainLane(1, 3))[0]).toBeLessThan(-9.15);
    expect(laneCoordinate(NORTHBOUND_TRACK, distance, trainLane(-1, 3))[0]).toBeGreaterThan(-9.15);
  });

  it.each(ZOOMS)("no zoom %d, dois comboios cruzam-se sem se tocarem", (zoom) => {
    const scale = trainScale(zoom);
    const distance = trackLength(NORTHBOUND_TRACK) / 2;
    const forward = carriagePolygons(NORTHBOUND_TRACK, distance, scale, trainLane(1, scale)).flat();
    const backward = carriagePolygons(NORTHBOUND_TRACK, distance, scale, trainLane(-1, scale)).flat();

    expect(Math.max(...forward.map(([longitude]) => longitude)))
      .toBeLessThan(Math.min(...backward.map(([longitude]) => longitude)));
  });

  it("afasta as duas vias o suficiente para se distinguirem ao longe", () => {
    ZOOMS.forEach((zoom) => expect(lanePixels(zoom)).toBeGreaterThan(2));
  });

  it("mantém separados os comboios que se cruzam em qualquer ponto das linhas reais", () => {
    const scale = trainScale(15.5);
    for (const track of Object.values(lisbonTracks)) {
      for (let distance = 0; distance <= trackLength(track); distance += 100) {
        const forward = laneCoordinate(track, distance, trainLane(1, scale));
        const backward = laneCoordinate(track, distance, trainLane(-1, scale));
        const metersApart = Math.hypot((forward[0] - backward[0]) * 86_800, (forward[1] - backward[1]) * 111_320);
        // Largura de um comboio a este zoom, com a folga.
        expect(metersApart).toBeGreaterThan(2 * (3.2 * scale + 1));
      }
    }
  });
});
