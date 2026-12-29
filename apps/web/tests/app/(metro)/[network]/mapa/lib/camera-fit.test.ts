import { describe, expect, it } from "vitest";
import { fitCamera, type CameraView } from "@/app/(metro)/[network]/mapa/lib/camera-fit";
import { lisbonTracks } from "@/app/(metro)/[network]/mapa/lib/map-network";
import type { Coordinate } from "@/app/(metro)/[network]/mapa/lib/track-geometry";

const NETWORK_POINTS = Object.values(lisbonTracks).flatMap((track) => track.points);
const FLAT_VIEW: CameraView = {
  width: 1280,
  height: 800,
  padding: { top: 0, right: 0, bottom: 0, left: 0 },
  pitch: 0,
  bearing: 0,
  verticalFieldOfView: 36.87,
};

describe("fitCamera", () => {
  it("enquadra o mundo inteiro no zoom 0 num ecrã com o seu tamanho", () => {
    const { center, zoom } = fitCamera([[-180, 85.0511288], [180, -85.0511288]], { ...FLAT_VIEW, width: 512, height: 512 });

    expect(zoom).toBeCloseTo(0, 5);
    expect(center[0]).toBeCloseTo(0, 5);
    expect(center[1]).toBeCloseTo(0, 5);
  });

  it("aproxima mais com a vista inclinada quando é a altura que limita", () => {
    const view = { ...FLAT_VIEW, width: 4_000 };

    expect(fitCamera(NETWORK_POINTS, { ...view, pitch: 58 }).zoom).toBeGreaterThan(fitCamera(NETWORK_POINTS, view).zoom);
  });

  it("afasta o mapa quando os painéis tapam parte do ecrã", () => {
    const view = { ...FLAT_VIEW, pitch: 58, bearing: -18 };
    const covered = { ...view, padding: { top: 120, right: 100, bottom: 40, left: 350 } };

    expect(fitCamera(NETWORK_POINTS, covered).zoom).toBeLessThan(fitCamera(NETWORK_POINTS, view).zoom);
  });

  it("projeta a rede centrada e a ocupar toda a área livre", () => {
    const view = { ...FLAT_VIEW, pitch: 58, bearing: -18, padding: { top: 120, right: 100, bottom: 40, left: 350 } };
    const { center, zoom } = fitCamera(NETWORK_POINTS, view);
    const screen = NETWORK_POINTS.map((point) => projectLikeMapLibre(point, center, zoom, view));
    const left = Math.min(...screen.map(({ x }) => x));
    const right = Math.max(...screen.map(({ x }) => x));
    const top = Math.min(...screen.map(({ y }) => y));
    const bottom = Math.max(...screen.map(({ y }) => y));

    // A largura é a dimensão que limita; na altura sobra espaço, igual dos dois lados.
    expect(left).toBeCloseTo(350, 0);
    expect(right).toBeCloseTo(1180, 0);
    expect(top - 120).toBeCloseTo(760 - bottom, 0);
    expect(top).toBeGreaterThan(120);
  });

  it.each([0, 58, 70])("dá uma câmara válida num ecrã pequeno, com %i graus de inclinação", (pitch) => {
    const { center, zoom } = fitCamera(NETWORK_POINTS, { ...FLAT_VIEW, width: 320, height: 568, pitch, bearing: 137 });

    expect(zoom).toBeGreaterThan(8);
    expect(zoom).toBeLessThan(14);
    expect(center[0]).toBeCloseTo(-9.15, 1);
    expect(center[1]).toBeCloseTo(38.74, 1);
  });
});

/** Projeção independente da de `fitCamera`: roda a posição em 3D e divide pela profundidade até à câmara. */
function projectLikeMapLibre(point: Coordinate, center: Coordinate, zoom: number, view: CameraView) {
  const radians = Math.PI / 180;
  const worldSize = 512 * 2 ** zoom;
  const east = (point[0] - center[0]) / 360 * worldSize;
  const mercator = (latitude: number) => Math.log(Math.tan(Math.PI / 4 + latitude * radians / 2)) / (2 * Math.PI);
  const north = (mercator(point[1]) - mercator(center[1])) * worldSize;
  const bearing = view.bearing * radians;
  const right = east * Math.cos(bearing) - north * Math.sin(bearing);
  const forward = east * Math.sin(bearing) + north * Math.cos(bearing);
  const focalLength = view.height / 2 / Math.tan(view.verticalFieldOfView * radians / 2);
  const depth = focalLength + forward * Math.sin(view.pitch * radians);
  const { top, right: paddingRight, bottom, left } = view.padding;

  return {
    x: (left + view.width - paddingRight) / 2 + right * focalLength / depth,
    y: (top + view.height - bottom) / 2 - forward * Math.cos(view.pitch * radians) * focalLength / depth,
  };
}
