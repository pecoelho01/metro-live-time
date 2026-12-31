"use client";

import { useEffect, useEffectEvent } from "react";
import { useMapPanAndZoom } from "@/app/(metro)/[network]/mapa/hooks/useMapPanAndZoom";
import { MapZoomControls } from "@/app/(metro)/[network]/mapa/ui/MapZoomControls";
import {
  liveTrainPosition,
  type LiveTrain,
  type LiveTrainPosition,
} from "@/app/(metro)/[network]/mapa/lib/live-map";
import {
  mapMarkerScale,
  MAXIMUM_MAP_ZOOM,
  stationLabelLevel,
} from "@/app/(metro)/[network]/mapa/lib/map-interactions";
import {
  routePoints,
  type MapProjection,
  type ProjectedPoint,
} from "@/app/(metro)/[network]/mapa/lib/map-projection";
import type { LineFrame } from "@/app/(metro)/[network]/mapa/lib/map-selection";
import type { NetworkConfig, Station } from "@/app/lib/metro/types";

// Os nomes mantêm este tamanho no ecrã seja qual for o zoom.
const STATION_LABEL_SIZE_PX = 13;
const STATION_LABEL_OUTLINE_PX = 4;
/** Do eixo da linha a cada via: meia altura do comboio, com o contorno, e uma folga. */
const LANE_OFFSET = 12;
const RAIL_WIDTH = 7;

export function NetworkMapDiagram({
  network,
  projection,
  visibleLines,
  visibleStations,
  visibleTrains,
  lineToFrame,
  selectedTrain,
  selectedStationCode,
  initialFocusPoint,
  now,
  onSelectTrain,
  onSelectStation,
}: {
  network: NetworkConfig;
  projection: MapProjection;
  visibleLines: Array<[string, string[]]>;
  visibleStations: Station[];
  visibleTrains: LiveTrain[];
  lineToFrame: LineFrame | null;
  selectedTrain: LiveTrain | null;
  selectedStationCode: string | null;
  initialFocusPoint: ProjectedPoint | null;
  now: number;
  onSelectTrain: (train: LiveTrain) => void;
  onSelectStation: (station: Station) => void;
}) {
  const mapSize = { width: projection.width, height: projection.height };
  const map = useMapPanAndZoom({ mapSize, initialFocusPoint });
  const { scrollerRef, zoom, isDragging, scrollerHandlers } = map;
  const markerScale = mapMarkerScale(zoom);
  useFrameLine(lineToFrame, (line) => {
    if (line === "all") {
      map.recenterNetwork();
    } else {
      map.showPoints((network.lineRoutes[line] ?? []).flatMap((code) => projection.points[code] ?? []));
    }
  });

  return (
    <>
      <MapZoomControls
        canZoomIn={zoom < MAXIMUM_MAP_ZOOM}
        canZoomOut={zoom > map.minimumZoom}
        onZoomIn={map.zoomIn}
        onZoomOut={map.zoomOut}
        onRecenter={map.recenterNetwork}
      />
      <div
        ref={scrollerRef}
        className={[
          "network-map__scroller",
          isDragging ? "is-dragging" : "",
        ].filter(Boolean).join(" ")}
        tabIndex={0}
        aria-label={[
          "Mapa interativo.",
          "Arraste para deslocar.",
          "Use a pinça, a roda do rato ou as teclas + e − para ampliar.",
        ].join(" ")}
        {...scrollerHandlers}
      >
        <svg
          className={`network-map__svg network-map__svg--labels-${stationLabelLevel(zoom)}`}
          viewBox={`0 0 ${projection.width} ${projection.height}`}
          role="group"
          aria-label="Mapa do metro em tempo real"
          style={{ width: `${projection.width * zoom}px`, maxWidth: "none" }}
        >
          <rect
            className="network-map__background"
            width={projection.width}
            height={projection.height}
          />
          <g className="network-map__tiles" aria-hidden="true">
            {projection.tiles.map((tile) => (
              <image
                className="network-map__tile"
                href={tile.href}
                x={tile.x}
                y={tile.y}
                width={tile.size}
                height={tile.size}
                preserveAspectRatio="none"
                key={tile.href}
              />
            ))}
          </g>
          <g className="metro-map-lines">
            {visibleLines.map(([line, route]) => (
              <g key={line}>
                <polyline
                  className={`metro-map-line ${network.lineClass[line] || ""}`}
                  points={routePoints(route, projection.points)}
                  style={{ strokeWidth: (2 * LANE_OFFSET + RAIL_WIDTH) * markerScale }}
                />
                <polyline
                  className="metro-map-line-gap"
                  points={routePoints(route, projection.points)}
                  style={{ strokeWidth: (2 * LANE_OFFSET - RAIL_WIDTH) * markerScale }}
                />
              </g>
            ))}
          </g>
          <g className="metro-map-stations">
            {visibleStations.map((station) => (
              <MapStation
                key={station.code}
                station={station}
                point={projection.points[station.code]}
                zoom={zoom}
                markerScale={markerScale}
                selected={station.code === selectedStationCode}
                onSelect={onSelectStation}
              />
            ))}
          </g>
          <g className="live-train-layer">
            {visibleTrains.map((train) => {
              const position = liveTrainPosition(train, projection.points, now);
              if (!position) {
                return null;
              }

              return (
                <MapTrain
                  key={train.id}
                  train={train}
                  position={position}
                  selected={selectedTrain?.id === train.id}
                  markerScale={markerScale}
                  lineClass={network.lineClass[train.line] || ""}
                  onSelect={onSelectTrain}
                />
              );
            })}
          </g>
        </svg>
      </div>
    </>
  );
}

/** Só quando a pessoa escolhe um filtro, e não a cada passo do relógio. */
function useFrameLine(lineToFrame: LineFrame | null, frameLine: (line: string) => void) {
  const handleFrame = useEffectEvent(frameLine);

  useEffect(() => {
    if (lineToFrame) {
      handleFrame(lineToFrame.line);
    }
  }, [lineToFrame]);
}

function MapStation({ station, point, zoom, markerScale, selected, onSelect }: {
  station: Station;
  point: ProjectedPoint;
  zoom: number;
  markerScale: number;
  selected: boolean;
  onSelect: (station: Station) => void;
}) {
  const isInterchange = station.lines.length > 1;

  function handleKeyDown(event: React.KeyboardEvent<SVGGElement>) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onSelect(station);
    }
  }

  return (
    <g
      className={[
        "metro-map-station",
        isInterchange ? "interchange" : "",
        selected ? "active" : "",
      ].filter(Boolean).join(" ")}
      role="button"
      tabIndex={0}
      aria-label={`Estação ${station.name}`}
      aria-pressed={selected}
      onClick={() => onSelect(station)}
      onKeyDown={handleKeyDown}
    >
      <title>{station.name}</title>
      <g
        className="metro-map-station__icon"
        transform={`translate(${point.x} ${point.y}) scale(${markerScale})`}
      >
        <circle className="map-hitbox" r="18" />
        <path
          className="metro-map-station__roof"
          d="M-9 -2 L0 -9 L9 -2 Z"
        />
        <rect
          className="metro-map-station__building"
          x="-7.5"
          y="-2"
          width="15"
          height="12"
          rx="2"
        />
        <rect
          className="metro-map-station__door"
          x="-2.1"
          y="3"
          width="4.2"
          height="7"
          rx="1"
        />
      </g>
      <text
        className="metro-map-station__label"
        x={point.x + 12 * markerScale}
        y={point.y - 9 * markerScale}
        fontSize={STATION_LABEL_SIZE_PX / zoom}
        strokeWidth={STATION_LABEL_OUTLINE_PX / zoom}
      >
        {station.name}
      </text>
    </g>
  );
}

function MapTrain({ train, position, selected, markerScale, lineClass, onSelect }: {
  train: LiveTrain;
  position: LiveTrainPosition;
  selected: boolean;
  markerScale: number;
  lineClass: string;
  onSelect: (train: LiveTrain) => void;
}) {
  function handleKeyDown(event: React.KeyboardEvent<SVGGElement>) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onSelect(train);
    }
  }

  return (
    <g
      className={[
        "metro-map-train",
        lineClass,
        selected ? "selected" : "",
        position.stopped ? "stopped" : "",
      ].filter(Boolean).join(" ")}
      transform={[
        `translate(${position.x.toFixed(1)} ${position.y.toFixed(1)})`,
        `rotate(${position.angle.toFixed(1)})`,
        `scale(${markerScale})`,
        // À esquerda do sentido da marcha, como circula o Metro de Lisboa.
        `translate(0 ${-LANE_OFFSET})`,
      ].join(" ")}
      role="button"
      tabIndex={0}
      aria-label={`${train.line}, sentido ${train.direction}`}
      onClick={() => onSelect(train)}
      onKeyDown={handleKeyDown}
    >
      <title>{`${train.line} — ${train.direction}`}</title>
      <rect
        className="metro-map-train__shadow"
        x="-18"
        y="-11"
        width="36"
        height="22"
        rx="8"
      />
      <rect
        className="metro-map-train__body"
        x="-16"
        y="-9"
        width="32"
        height="18"
        rx="6"
      />
      <rect
        className="metro-map-train__window"
        x="-9"
        y="-5"
        width="6"
        height="5"
        rx="1.5"
      />
      <rect
        className="metro-map-train__window"
        x="1"
        y="-5"
        width="6"
        height="5"
        rx="1.5"
      />
      <circle className="metro-map-train__light" cx="11" cy="4" r="2" />
    </g>
  );
}
