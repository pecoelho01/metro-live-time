/** [longitude, latitude], como no GeoJSON. */
export type Coordinate = [number, number];

export interface Track {
  points: Coordinate[];
  /** Metros desde o início do traçado até cada ponto. */
  distances: number[];
  /** Metros desde o início do traçado até à paragem de cada estação. */
  stopDistances: Record<string, number>;
}

export interface TrackPoint {
  coordinate: Coordinate;
  /** Rumo em graus, a partir do norte e no sentido dos ponteiros do relógio. */
  bearing: number;
}

const METERS_PER_DEGREE = 111_320;

export function createTrack(points: Coordinate[], stops: Record<string, Coordinate>): Track {
  const distances = [0];
  for (let index = 1; index < points.length; index += 1) {
    distances.push(distances[index - 1] + distanceBetween(points[index - 1], points[index]));
  }

  const stopDistances = Object.fromEntries(Object.entries(stops).map(([code, stop]) => {
    const index = points.findIndex((point) => point[0] === stop[0] && point[1] === stop[1]);
    if (index < 0) {
      throw new Error(`A paragem ${code} não é um vértice do traçado.`);
    }
    return [code, distances[index]];
  }));

  return { points, distances, stopDistances };
}

export function trackLength(track: Track): number {
  return track.distances.at(-1) ?? 0;
}

export function pointAtDistance(track: Track, distance: number): TrackPoint {
  const clamped = Math.max(0, Math.min(trackLength(track), distance));
  const endIndex = segmentEndIndex(track, clamped);
  const start = track.points[endIndex - 1];
  const end = track.points[endIndex];
  const segmentLength = track.distances[endIndex] - track.distances[endIndex - 1];
  const share = segmentLength > 0 ? (clamped - track.distances[endIndex - 1]) / segmentLength : 0;

  return {
    coordinate: [start[0] + (end[0] - start[0]) * share, start[1] + (end[1] - start[1]) * share],
    bearing: bearingBetween(start, end),
  };
}

/** Pontos do traçado entre duas distâncias, incluindo os extremos, para acompanhar as curvas. */
export function sliceTrack(track: Track, startDistance: number, endDistance: number): Coordinate[] {
  const inner = track.points.filter((_, index) => (
    track.distances[index] > startDistance && track.distances[index] < endDistance
  ));

  return [
    pointAtDistance(track, startDistance).coordinate,
    ...inner,
    pointAtDistance(track, endDistance).coordinate,
  ];
}

/** Desloca um ponto uns metros segundo um rumo. */
export function offsetCoordinate(origin: Coordinate, bearing: number, meters: number): Coordinate {
  const radians = toRadians(bearing);

  return [
    origin[0] + (Math.sin(radians) * meters) / (METERS_PER_DEGREE * Math.cos(toRadians(origin[1]))),
    origin[1] + (Math.cos(radians) * meters) / METERS_PER_DEGREE,
  ];
}

/** Aproximação plana, suficiente à escala de uma cidade. */
function metersBetween(from: Coordinate, to: Coordinate) {
  const middleLatitude = toRadians((from[1] + to[1]) / 2);

  return {
    east: (to[0] - from[0]) * METERS_PER_DEGREE * Math.cos(middleLatitude),
    north: (to[1] - from[1]) * METERS_PER_DEGREE,
  };
}

function distanceBetween(from: Coordinate, to: Coordinate): number {
  const { east, north } = metersBetween(from, to);
  return Math.hypot(east, north);
}

function bearingBetween(from: Coordinate, to: Coordinate): number {
  const { east, north } = metersBetween(from, to);
  return (Math.atan2(east, north) * 180 / Math.PI + 360) % 360;
}

/** Índice do ponto que fecha o segmento onde está a distância (pesquisa binária). */
function segmentEndIndex(track: Track, distance: number): number {
  let low = 1;
  let high = track.points.length - 1;

  while (low < high) {
    const middle = (low + high) >> 1;
    if (track.distances[middle] < distance) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }

  return low;
}

function toRadians(degrees: number): number {
  return degrees * Math.PI / 180;
}
