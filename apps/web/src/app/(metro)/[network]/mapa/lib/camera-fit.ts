import type { Coordinate } from "@/app/(metro)/[network]/mapa/lib/track-geometry";

export interface CameraView {
  width: number;
  height: number;
  padding: { top: number; right: number; bottom: number; left: number };
  /** Ângulos em graus. */
  pitch: number;
  bearing: number;
  verticalFieldOfView: number;
}

interface ScreenPoint {
  x: number;
  y: number;
}

/** Largura do mundo, em píxeis, no zoom 0 do MapLibre. */
const WORLD_SIZE_PX = 512;
// Cada passo reduz o erro para cerca de metade, por isso sobra precisão muito abaixo de um píxel.
const FIT_STEPS = 40;

/**
 * Centro e zoom que enquadram os pontos na área livre do ecrã. O `cameraForBounds` do MapLibre ignora a
 * inclinação e, na vista 3D, deixa a rede pequena e descentrada.
 */
export function fitCamera(points: Coordinate[], view: CameraView): { center: Coordinate; zoom: number } {
  const freeWidth = Math.max(1, view.width - view.padding.left - view.padding.right);
  const freeHeight = Math.max(1, view.height - view.padding.top - view.padding.bottom);
  const worldPoints = points.map((point) => rotate(toWorld(point), -view.bearing));
  const flatBox = boundingBox(worldPoints);
  let center = flatBox.center;
  let scale = Math.min(freeWidth / flatBox.width, freeHeight / flatBox.height) / 2;

  // Com perspetiva, o tamanho no ecrã depende do centro e vice-versa: aproxima-se dos dois aos poucos.
  for (let step = 0; step < FIT_STEPS; step += 1) {
    const box = boundingBox(worldPoints.map((point) => projectToScreen(point, center, scale, view)));
    center = {
      x: center.x + box.center.x / scale,
      y: center.y + box.center.y / (scale * Math.cos(toRadians(view.pitch))),
    };
    scale *= Math.sqrt(Math.min(freeWidth / box.width, freeHeight / box.height));
  }

  return { center: toCoordinate(rotate(center, view.bearing)), zoom: Math.log2(scale / WORLD_SIZE_PX) };
}

/** Posição no ecrã em relação ao centro da área livre. */
function projectToScreen(point: ScreenPoint, center: ScreenPoint, scale: number, view: CameraView): ScreenPoint {
  const pitch = toRadians(view.pitch);
  const x = (point.x - center.x) * scale;
  const y = (point.y - center.y) * scale;
  const cameraDistance = view.height / 2 / Math.tan(toRadians(view.verticalFieldOfView) / 2);
  const perspective = cameraDistance / (cameraDistance - y * Math.sin(pitch));

  return { x: x * perspective, y: y * Math.cos(pitch) * perspective };
}

function boundingBox(points: ScreenPoint[]) {
  const horizontal = points.map((point) => point.x);
  const vertical = points.map((point) => point.y);
  const left = Math.min(...horizontal);
  const right = Math.max(...horizontal);
  const top = Math.min(...vertical);
  const bottom = Math.max(...vertical);

  return { width: right - left, height: bottom - top, center: { x: (left + right) / 2, y: (top + bottom) / 2 } };
}

/** Mercator, com o mundo inteiro entre 0 e 1. */
function toWorld([longitude, latitude]: Coordinate): ScreenPoint {
  return {
    x: (longitude + 180) / 360,
    y: (1 - Math.asinh(Math.tan(toRadians(latitude))) / Math.PI) / 2,
  };
}

function toCoordinate({ x, y }: ScreenPoint): Coordinate {
  return [x * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180 / Math.PI];
}

function rotate({ x, y }: ScreenPoint, degrees: number): ScreenPoint {
  const angle = toRadians(degrees);
  return { x: x * Math.cos(angle) - y * Math.sin(angle), y: x * Math.sin(angle) + y * Math.cos(angle) };
}

function toRadians(degrees: number): number {
  return degrees * Math.PI / 180;
}
