"use client";

import { Marker, type Map as MapLibreMap } from "maplibre-gl";
import { useEffect, useRef, useState, type MouseEvent, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import type { LiveTrain } from "@/app/(metro)/[network]/mapa/lib/live-map";
import { stationCoordinate } from "@/app/(metro)/[network]/mapa/lib/map-network";
import { mapStationLabelLevel } from "@/app/(metro)/[network]/mapa/lib/map-style";
import { chooseMarkerTarget } from "@/app/(metro)/[network]/mapa/lib/marker-target";
import type { Coordinate } from "@/app/(metro)/[network]/mapa/lib/track-geometry";
import type { Station } from "@/app/lib/metro/types";

/** Elemento HTML preso a um ponto do mapa; o conteúdo continua a ser desenhado pelo React. */
function MapMarker({ map, className, getCoordinate, markersRef, markerId, children }: {
  map: MapLibreMap;
  className: string;
  getCoordinate: () => Coordinate;
  markersRef?: RefObject<Map<string, Marker>>;
  markerId: string;
  children: ReactNode;
}) {
  const [element] = useState(() => document.createElement("div"));
  // Só a posição inicial: quem move o marcador é a animação.
  const getCoordinateRef = useRef(getCoordinate);

  useEffect(() => {
    element.classList.add(...className.split(" "));
    const marker = new Marker({ element, subpixelPositioning: true }).setLngLat(getCoordinateRef.current()).addTo(map);
    const markers = markersRef?.current;
    markers?.set(markerId, marker);

    return () => {
      markers?.delete(markerId);
      marker.remove();
    };
  }, [map, element, className, markersRef, markerId]);

  return createPortal(children, element);
}

/**
 * Com os alvos sobrepostos, um toque ou clique pode ser para outro marcador que não o de cima: esse é clicado e
 * seleciona-se a si próprio. O teclado e as tecnologias de apoio (`detail` 0) ficam sempre com o seu botão.
 * O `mousedown` do MapLibre impede o foco no clique; é preciso para o devolver ao fechar os detalhes.
 */
function focusAndSelect<T>({ event, map, selection, onSelect }: {
  event: MouseEvent<HTMLButtonElement>;
  map: MapLibreMap;
  selection: T;
  onSelect: (selection: T) => void;
}) {
  const target = event.detail > 0 ? tappedMarkerButton(event, map) : null;
  if (target && target !== event.currentTarget) {
    event.stopPropagation();
    target.click();
    return;
  }

  event.currentTarget.focus({ preventScroll: true });
  onSelect(selection);
}

function tappedMarkerButton({ clientX, clientY }: MouseEvent, map: MapLibreMap): HTMLButtonElement | null {
  const candidates = document.elementsFromPoint(clientX, clientY).flatMap((element) => {
    if (!(element instanceof HTMLButtonElement) || !element.matches(".map-station, .map-train")) {
      return [];
    }

    const bounds = element.getBoundingClientRect();
    const distance = Math.hypot(clientX - bounds.x - bounds.width / 2, clientY - bounds.y - bounds.height / 2);
    const kind = element.classList.contains("map-station") ? "station" as const : "train" as const;
    return [{ button: element, kind, distance }];
  });
  const isZoomedOut = mapStationLabelLevel(map.getZoom()) !== "all";

  return chooseMarkerTarget(candidates, isZoomedOut)?.button ?? null;
}

export function StationMarker({ map, station, selected, onSelect, onKeyboardFocus }: {
  map: MapLibreMap;
  station: Station;
  selected: boolean;
  onSelect: (station: Station) => void;
  onKeyboardFocus: (coordinate: Coordinate) => void;
}) {
  const coordinate = stationCoordinate(station.code);
  if (!coordinate) {
    return null;
  }

  const isInterchange = station.lines.length > 1;

  return (
    <MapMarker map={map} className="map-marker map-marker--station" markerId={station.code} getCoordinate={() => coordinate}>
      <button
        type="button"
        className={`map-station${isInterchange ? " map-station--interchange" : ""}`}
        aria-label={`Estação ${station.name}`}
        aria-pressed={selected}
        title={station.name}
        onClick={(event) => focusAndSelect({ event, map, selection: station, onSelect })}
        onFocus={(event) => focusIfHidden(event.currentTarget, map, coordinate, onKeyboardFocus)}
      >
        <span className="map-station__dot" aria-hidden="true" />
        <span className="map-station__label" aria-hidden="true">{station.name}</span>
      </button>
    </MapMarker>
  );
}

export function TrainMarker({ map, train, selected, markersRef, getCoordinate, onSelect, onKeyboardFocus }: {
  map: MapLibreMap;
  train: LiveTrain;
  selected: boolean;
  markersRef: RefObject<Map<string, Marker>>;
  getCoordinate: () => Coordinate;
  onSelect: (train: LiveTrain) => void;
  onKeyboardFocus: (coordinate: Coordinate) => void;
}) {
  return (
    <MapMarker map={map} className="map-marker map-marker--train" markerId={train.id} markersRef={markersRef} getCoordinate={getCoordinate}>
      <button
        type="button"
        className={`map-train${selected ? " map-train--selected" : ""}`}
        aria-label={`${train.line}, sentido ${train.direction}`}
        title={`${train.line} — ${train.direction}`}
        onClick={(event) => focusAndSelect({ event, map, selection: train, onSelect })}
        onFocus={(event) => focusIfHidden(event.currentTarget, map, getCoordinate(), onKeyboardFocus)}
      />
    </MapMarker>
  );
}

/** Com o teclado, um marcador fora do ecrã é trazido para a vista, para o foco se ver. */
function focusIfHidden(
  element: HTMLElement,
  map: MapLibreMap,
  coordinate: Coordinate,
  onKeyboardFocus: (coordinate: Coordinate) => void,
) {
  if (!element.matches(":focus-visible")) {
    return;
  }

  const point = map.project(coordinate);
  const { clientWidth, clientHeight } = map.getContainer();
  if (point.x < 0 || point.y < 0 || point.x > clientWidth || point.y > clientHeight) {
    onKeyboardFocus(coordinate);
  }
}
