import { describe, expect, it } from "vitest";
import { createTrack } from "@/app/(metro)/[network]/mapa/lib/track-geometry";
import { lisbonLineRoutes } from "@/app/lib/metro/lisbon/data";
import { lisbonLineTracks, lisbonTrackStops } from "@/app/lib/metro/lisbon/tracks";

describe("traçado das linhas de Lisboa", () => {
  it.each(Object.entries(lisbonLineRoutes))("a linha %s tem todas as paragens, por ordem", (line, route) => {
    const stops = lisbonTrackStops[line];
    expect(Object.keys(stops).sort()).toEqual([...route].sort());

    // `createTrack` falha quando uma paragem não é um vértice do traçado.
    const track = createTrack(lisbonLineTracks[line], stops);
    const distances = route.map((code) => track.stopDistances[code]);
    distances.slice(1).forEach((distance, index) => expect(distance).toBeGreaterThan(distances[index]));
  });
});
