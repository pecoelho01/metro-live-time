import {
  offsetCoordinate,
  pointAtDistance,
  sliceTrack,
  trackLength,
  type Coordinate,
  type Track,
} from "@/app/(metro)/[network]/mapa/lib/track-geometry";

const CARRIAGES = 4;
const CARRIAGE_LENGTH_METERS = 17;
const CARRIAGE_GAP_METERS = 1.5;
const CARRIAGE_HALF_WIDTH_METERS = 3.2;
// Folga fixa na largura, para as carruagens sobressaírem do traçado mesmo ao perto.
const CARRIAGE_EXTRA_HALF_WIDTH_METERS = 2;
const CARRIAGE_HEIGHT_METERS = 7;
// Altura mínima acima dos prédios baixos, para os comboios não ficarem tapados.
const CARRIAGE_CLEARANCE_METERS = 16;
const MINIMUM_SCALE = 2.4;
// Zoom em que a escala chega a 1; abaixo dele, o comboio cresce para se manter visível.
const NATURAL_SIZE_ZOOM = 15.2;

/** Ampliação dos comboios segundo o zoom, para terem um tamanho mínimo visível ao longe. */
export function trainScale(zoom: number): number {
  return Math.max(MINIMUM_SCALE, 2 ** (NATURAL_SIZE_ZOOM - zoom));
}

export function trainHeight(scale: number): number {
  return CARRIAGE_HEIGHT_METERS * scale + CARRIAGE_CLEARANCE_METERS;
}

/** Um polígono fechado por carruagem, ao longo do traçado e centrado na distância do comboio. */
export function carriagePolygons(track: Track, distance: number, scale: number): Coordinate[][] {
  const length = CARRIAGE_LENGTH_METERS * scale;
  const step = length + CARRIAGE_GAP_METERS * scale;
  const halfTrain = (step * CARRIAGES) / 2;
  // Nos terminais, o comboio encosta ao fim da linha em vez de sair do traçado.
  const center = Math.max(halfTrain, Math.min(trackLength(track) - halfTrain, distance));
  const halfWidth = CARRIAGE_HALF_WIDTH_METERS * scale + CARRIAGE_EXTRA_HALF_WIDTH_METERS;

  return Array.from({ length: CARRIAGES }, (_, carriage) => {
    const start = center - halfTrain + carriage * step;
    return corridorPolygon(track, start, start + length, halfWidth);
  });
}

function corridorPolygon(track: Track, start: number, end: number, halfWidth: number): Coordinate[] {
  const path = sliceTrack(track, start, end);
  const startBearing = pointAtDistance(track, start).bearing;
  const endBearing = pointAtDistance(track, end).bearing;

  function side(angle: number) {
    return path.map((point, index) => {
      // Nos vértices interiores, o rumo vem do segmento que liga os vizinhos.
      const isFirst = index === 0;
      const isLast = index === path.length - 1;
      let bearing = isFirst ? startBearing : endBearing;
      if (!isFirst && !isLast) {
        bearing = averageBearing(path[index - 1], path[index + 1]);
      }
      return offsetCoordinate(point, bearing + angle, halfWidth);
    });
  }

  const right = side(90);
  return [...right, ...side(-90).reverse(), right[0]];
}

function averageBearing(before: Coordinate, after: Coordinate): number {
  const east = (after[0] - before[0]) * Math.cos(before[1] * Math.PI / 180);
  return Math.atan2(east, after[1] - before[1]) * 180 / Math.PI;
}
