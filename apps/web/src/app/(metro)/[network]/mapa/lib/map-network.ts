import { createTrack, type Coordinate } from "@/app/(metro)/[network]/mapa/lib/track-geometry";
import { lisbonLineTracks, lisbonTrackStops } from "@/app/lib/metro/lisbon/tracks";

export const lisbonTracks = Object.fromEntries(
  Object.entries(lisbonLineTracks).map(([line, points]) => [line, createTrack(points, lisbonTrackStops[line])]),
);

/** Uma estação de correspondência fica a meio das paragens das suas linhas. */
export function stationCoordinate(stationCode: string): Coordinate | null {
  const stops = Object.values(lisbonTrackStops).flatMap((lineStops) => Object.hasOwn(lineStops, stationCode) ? [lineStops[stationCode]] : []);
  if (!stops.length) {
    return null;
  }

  return [
    stops.reduce((sum, stop) => sum + stop[0], 0) / stops.length,
    stops.reduce((sum, stop) => sum + stop[1], 0) / stops.length,
  ];
}
