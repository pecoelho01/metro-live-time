"use client";

import type { GeoJSONSource, Map as MapLibreMap, Marker } from "maplibre-gl";
import { useEffect, useState, type RefObject } from "react";
import { liveTrainTrackPosition, type LiveTrain } from "@/app/(metro)/[network]/mapa/lib/live-map";
import { laneCoordinate, lisbonTracks } from "@/app/(metro)/[network]/mapa/lib/map-network";
import { lineColor, TRAINS_SOURCE } from "@/app/(metro)/[network]/mapa/lib/map-style";
import type { Coordinate } from "@/app/(metro)/[network]/mapa/lib/track-geometry";
import { carriagePolygons, trainHeight, trainLane, trainScale } from "@/app/(metro)/[network]/mapa/lib/train-shapes";

// Cerca de 25 fotogramas por segundo; com menos movimento, um por segundo.
const FRAME_INTERVAL_MS = 40;
const MAXIMUM_SCALE_DRIFT = 0.1;
const REDUCED_MOTION_FRAME_INTERVAL_MS = 1_000;

interface TrainAnimation {
  map: MapLibreMap | null;
  styleRevision: number;
  isContextLostRef: RefObject<boolean>;
  trains: LiveTrain[];
  lineClasses: Record<string, string>;
  markersRef: RefObject<Map<string, Marker>>;
  followTrain: (trainId: string, coordinate: Coordinate) => void;
}

/**
 * Posiciona os comboios fora do React, para o mapa não voltar a renderizar a cada fotograma. Devolve quantos
 * comboios o WebGL já carregou e em que versão do estilo, para se saber quando o mapa está desenhado.
 */
export function useTrainAnimation(animation: TrainAnimation) {
  const { map, styleRevision, isContextLostRef, trains, lineClasses, markersRef, followTrain } = animation;

  const [drawn, setDrawn] = useState<{ styleRevision: number; trainCount: number } | null>(null);

  useEffect(() => {
    if (!map) {
      return;
    }

    const loadedMap = map;
    let sentTrainCount: number | null = null;
    let reportedTrainCount: number | null = null;
    function hasPendingTrains() {
      return sentTrainCount !== null && sentTrainCount !== reportedTrainCount;
    }

    function reportLoadedTrains() {
      if (!hasPendingTrains() || !loadedMap.getSource(TRAINS_SOURCE) || !loadedMap.isSourceLoaded(TRAINS_SOURCE)) {
        return;
      }
      reportedTrainCount = sentTrainCount;
      setDrawn({ styleRevision, trainCount: sentTrainCount! });
    }

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    let lastDrawAt = 0;
    let lastSignature = "";
    let drawnScale = 0;

    function draw() {
      const source = isContextLostRef.current ? undefined : map?.getSource<GeoJSONSource>(TRAINS_SOURCE);
      if (!map || !source) {
        return;
      }

      const scale = trainScale(map.getZoom());
      // Durante um gesto, os comboios quase não se movem e redesenhá-los só tirava fluidez, a não ser que o zoom
      // já os tenha afastado das vias.
      if (map.isMoving() && Math.abs(scale / drawnScale - 1) < MAXIMUM_SCALE_DRIFT) {
        return;
      }
      drawnScale = scale;
      const now = Date.now();
      const visibleTrains = trains.flatMap((train) => {
        const track = lisbonTracks[train.line];
        const position = track ? liveTrainTrackPosition(train, track, now) : null;
        const marker = markersRef.current.get(train.id);
        if (marker) {
          marker.getElement().hidden = !position;
        }
        if (!position) {
          return [];
        }

        const lane = trainLane(position.direction, scale);
        const coordinate = laneCoordinate(track, position.distance, lane);
        marker?.setLngLat(coordinate);
        followTrain(train.id, coordinate);
        return [{ train, track, lane, distance: position.distance }];
      });

      // Sem movimento nem mudança de zoom, os dados ficam como estão e o mapa pode parar de desenhar.
      const signature = `${scale.toFixed(2)}|${visibleTrains.map(({ train, distance }) => `${train.id}:${distance.toFixed(1)}`).join()}`;
      if (signature === lastSignature) {
        return;
      }
      // Num dispositivo lento, um envio por fotograma nunca deixaria acabar de carregar os comboios que entraram.
      reportLoadedTrains();
      if (hasPendingTrains()) {
        return;
      }
      lastSignature = signature;
      sentTrainCount = visibleTrains.length;
      source.setData({
        type: "FeatureCollection",
        features: visibleTrains.flatMap(({ train, track, lane, distance }) => {
          const properties = { color: lineColor(lineClasses[train.line]), height: trainHeight(scale) };
          return carriagePolygons(track, distance, scale, lane).map((ring) => ({
            type: "Feature" as const,
            geometry: { type: "Polygon" as const, coordinates: [ring] },
            properties,
          }));
        }),
      });
    }

    function animate(frameTime: number) {
      frame = window.requestAnimationFrame(animate);
      const interval = reducedMotion.matches ? REDUCED_MOTION_FRAME_INTERVAL_MS : FRAME_INTERVAL_MS;
      if (frameTime - lastDrawAt < interval || document.hidden) {
        return;
      }
      lastDrawAt = frameTime;
      draw();
    }

    loadedMap.on("sourcedata", reportLoadedTrains);
    draw();
    frame = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(frame);
      loadedMap.off("sourcedata", reportLoadedTrains);
    };
  }, [map, styleRevision, isContextLostRef, trains, lineClasses, markersRef, followTrain]);

  return drawn;
}
