"use client";

import "@/app/(metro)/[network]/mapa/ui/network-map-3d.css";
import type { ExpressionSpecification, Map as MapLibreMap, Marker } from "maplibre-gl";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { networkCamera, STATION_ZOOM, tiltedView, TRAIN_ZOOM, useMapCamera } from "@/app/(metro)/[network]/mapa/hooks/useMapCamera";
import { useMapLibre } from "@/app/(metro)/[network]/mapa/hooks/useMapLibre";
import { useTrainAnimation } from "@/app/(metro)/[network]/mapa/hooks/useTrainAnimation";
import { liveTrainTrackPosition, type LiveTrain } from "@/app/(metro)/[network]/mapa/lib/live-map";
import { laneCoordinate, lisbonTracks, stationCoordinate } from "@/app/(metro)/[network]/mapa/lib/map-network";
import {
  addMetroLayers,
  DIMMED_LINE_OPACITY,
  mapStationLabelLevel,
  MAXIMUM_ZOOM,
  MINIMUM_ZOOM,
  TRACK_LAYERS,
} from "@/app/(metro)/[network]/mapa/lib/map-style";
import type { LineFrame } from "@/app/(metro)/[network]/mapa/lib/map-selection";
import type { Coordinate } from "@/app/(metro)/[network]/mapa/lib/track-geometry";
import { trainLane, trainScale } from "@/app/(metro)/[network]/mapa/lib/train-shapes";
import { MapAttribution } from "@/app/(metro)/[network]/mapa/ui/MapAttribution";
import { StationMarker, TrainMarker } from "@/app/(metro)/[network]/mapa/ui/MapMarkers";
import { MapZoomControls } from "@/app/(metro)/[network]/mapa/ui/MapZoomControls";
import type { NetworkConfig, Station } from "@/app/lib/metro/types";

const MAXIMUM_PITCH = 70;
// Nos telemóveis com ecrãs densos, desenhar à resolução total custa fluidez sem ganho visível.
const MAXIMUM_PIXEL_RATIO = 2;
const CANVAS_LABEL = "Mapa interativo. Arraste para deslocar; use as setas e as teclas + e − para ampliar.";

interface NetworkMap3DProps {
  network: NetworkConfig;
  trains: LiveTrain[];
  lineFilter: string;
  lineToFrame: LineFrame | null;
  selectedTrainId: string | null;
  selectedStationCode: string | null;
  preferredStationCode: string;
  onSelectTrain: (train: LiveTrain) => void;
  onSelectStation: (station: Station) => void;
  onUnavailable: (canRecover: boolean) => void;
}

export const NetworkMap3D = memo(function NetworkMap3D(props: NetworkMap3DProps) {
  const { network, trains, lineFilter, lineToFrame, selectedTrainId, selectedStationCode } = props;
  const containerRef = useRef<HTMLDivElement>(null);
  const markersRef = useRef(new Map<string, Marker>());
  const { map, cameraMap, styleRevision, isStyleReady, isContextLostRef } = useMapLibre(containerRef, {
    getCamera: (container) => initialCamera(container, props.preferredStationCode),
    onStyleLoad: (loadedMap) => addMetroLayers(loadedMap, network.lineClass),
    onUnavailable: props.onUnavailable,
  });
  const camera = useMapCamera(cameraMap, { startsOnNetwork: !stationCoordinate(props.preferredStationCode) });
  const { startFollowing, stopFollowing, focusPoint, showLine } = camera;
  const visibleTrains = useVisibleTrains(trains, lineFilter);
  const labelLevel = useStationLabelLevel(map);

  const drawn = useTrainAnimation({
    map,
    styleRevision,
    isContextLostRef,
    trains: visibleTrains,
    lineClasses: network.lineClass,
    markersRef,
    followTrain: camera.followTrain,
  });

  useLineFilter(map, styleRevision, lineFilter);

  // Antes dos efeitos da seleção, para ela ganhar quando o mapa volta a ser montado.
  useEffect(() => {
    if (lineToFrame) {
      showLine(lineToFrame.line);
    }
  }, [lineToFrame, showLine]);

  // Também cobre o comboio do endereço, que é selecionado sem passar por um clique no mapa.
  const trainsRef = useRef(trains);
  useEffect(() => {
    trainsRef.current = trains;
  }, [trains]);
  useEffect(() => {
    const train = trainsRef.current.find((candidate) => candidate.id === selectedTrainId);
    if (train) {
      startFollowing(train.id, trainCoordinate(train, TRAIN_ZOOM));
    } else {
      stopFollowing();
    }
  }, [selectedTrainId, startFollowing, stopFollowing]);

  // Num efeito, para a câmara se mover já com os detalhes no ecrã e os descontar.
  useEffect(() => {
    const coordinate = selectedStationCode ? stationCoordinate(selectedStationCode) : null;
    if (coordinate) {
      focusPoint(coordinate);
    }
  }, [selectedStationCode, focusPoint]);

  function selectTrain(train: LiveTrain) {
    startFollowing(train.id, trainCoordinate(train, TRAIN_ZOOM));
    props.onSelectTrain(train);
  }

  function selectStation(station: Station) {
    // Escolher de novo a mesma estação não muda a seleção, mas tem de a voltar a mostrar.
    const coordinate = station.code === selectedStationCode ? stationCoordinate(station.code) : null;
    if (coordinate) {
      focusPoint(coordinate);
    }
    props.onSelectStation(station);
  }

  return (
    <>
      <MapZoomControls
        canZoomIn={camera.canZoomIn}
        canZoomOut={camera.canZoomOut}
        onZoomIn={camera.zoomIn}
        onZoomOut={camera.zoomOut}
        onRecenter={camera.showNetwork}
      >
        <button type="button" className="network-map__tilt" aria-label="Vista 3D" aria-pressed={camera.isTilted} onClick={camera.toggleTilt}>
          3D
        </button>
      </MapZoomControls>
      <div
        className="network-map__canvas"
        role="group"
        aria-label="Mapa do metro em tempo real"
        data-ready={isStyleReady && drawn?.styleRevision === styleRevision ? "true" : undefined}
        data-trains={drawn?.trainCount}
        data-labels={labelLevel}
      >
        <div ref={containerRef} className="network-map__gl" />
      </div>
      {map ? network.stations.filter((station) => (
        lineFilter === "all" || station.lines.includes(lineFilter)
      )).map((station) => (
        <StationMarker
          key={station.code}
          map={map}
          station={station}
          selected={station.code === selectedStationCode}
          onSelect={selectStation}
          onKeyboardFocus={focusPoint}
        />
      )) : null}
      {map ? visibleTrains.map((train) => (
        <TrainMarker
          key={train.id}
          map={map}
          train={train}
          selected={train.id === selectedTrainId}
          markersRef={markersRef}
          getCoordinate={() => trainCoordinate(train, map.getZoom())}
          onSelect={selectTrain}
          onKeyboardFocus={focusPoint}
        />
      )) : null}
      <MapAttribution map={map} />
    </>
  );
});

function initialCamera(container: HTMLElement, preferredStationCode: string) {
  const stationCenter = stationCoordinate(preferredStationCode);
  const angles = tiltedView();
  const position = stationCenter ? { center: stationCenter, zoom: STATION_ZOOM } : networkCamera(container, angles);

  return {
    ...angles,
    ...position,
    minZoom: MINIMUM_ZOOM,
    maxZoom: MAXIMUM_ZOOM,
    maxPitch: MAXIMUM_PITCH,
    pixelRatio: Math.min(window.devicePixelRatio, MAXIMUM_PIXEL_RATIO),
    locale: { "Map.Title": CANVAS_LABEL },
  };
}

function trainCoordinate(train: LiveTrain, zoom: number): Coordinate {
  const track = lisbonTracks[train.line];
  const position = liveTrainTrackPosition(train, track);
  const lane = trainLane(position?.direction ?? train.directionSign, trainScale(zoom));
  return laneCoordinate(track, position?.distance ?? 0, lane);
}

/** A lista só muda com os dados ou o filtro, para a animação não recomeçar a cada render. */
function useVisibleTrains(trains: LiveTrain[], lineFilter: string) {
  return useMemo(
    () => trains.filter((train) => lineFilter === "all" || train.line === lineFilter),
    [trains, lineFilter],
  );
}

function useStationLabelLevel(map: MapLibreMap | null) {
  const [level, setLevel] = useState<string>();

  useEffect(() => {
    if (!map) {
      return;
    }

    const loadedMap = map;
    function update() {
      setLevel(mapStationLabelLevel(loadedMap.getZoom()));
    }

    update();
    loadedMap.on("zoom", update);
    return () => {
      loadedMap.off("zoom", update);
    };
  }, [map]);

  return level;
}

function useLineFilter(map: MapLibreMap | null, styleRevision: number, lineFilter: string) {
  const applyFilter = useCallback((loadedMap: MapLibreMap) => {
    const opacity: number | ExpressionSpecification = lineFilter === "all"
      ? 1
      : ["case", ["==", ["get", "line"], lineFilter], 1, DIMMED_LINE_OPACITY];
    TRACK_LAYERS.forEach((layer) => {
      if (loadedMap.getLayer(layer)) {
        loadedMap.setPaintProperty(layer, "line-opacity", opacity);
      }
    });
  }, [lineFilter]);

  useEffect(() => {
    if (map) {
      applyFilter(map);
    }
  }, [map, styleRevision, applyFilter]);
}
