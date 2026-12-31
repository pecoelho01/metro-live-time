"use client";

import type { EaseToOptions, Map as MapLibreMap, MapLibreEvent } from "maplibre-gl";
import { useCallback, useEffect, useRef, useState } from "react";
import { fitCamera } from "@/app/(metro)/[network]/mapa/lib/camera-fit";
import { lisbonTracks } from "@/app/(metro)/[network]/mapa/lib/map-network";
import { MAXIMUM_ZOOM, MINIMUM_ZOOM } from "@/app/(metro)/[network]/mapa/lib/map-style";
import type { Coordinate } from "@/app/(metro)/[network]/mapa/lib/track-geometry";

const TILTED_VIEW = { pitch: 58, bearing: -18 };
// Num telemóvel ao alto, menos inclinação para a rede aproveitar a altura do ecrã.
const PORTRAIT_TILTED_VIEW = { pitch: 40, bearing: -18 };
const FLAT_VIEW = { pitch: 0, bearing: 0 };
export const STATION_ZOOM = 15;
export const TRAIN_ZOOM = 15.5;
// Valor por omissão do MapLibre, em graus.
const VERTICAL_FIELD_OF_VIEW = 36.87;
const CAMERA_DURATION_MS = 1_200;
// Mais curta que as aproximações, para os botões responderem a toques seguidos.
const ZOOM_DURATION_MS = 300;
const COMPACT_SCREEN_QUERY = "(max-width: 760px)";
// Também usada em page.css: num ecrã baixo, os detalhes ocupam uma coluna à direita.
const SHORT_SCREEN_QUERY = "(max-height: 500px)";
const NETWORK_PADDING_PX = 32;
const COMPACT_NETWORK_PADDING_PX = 22;
// A partir desta inclinação, o botão mostra a vista como 3D.
const TILTED_MINIMUM_PITCH = 20;

interface ViewAngles {
  pitch: number;
  bearing: number;
}

export function tiltedView(): ViewAngles {
  const isPortraitPhone = window.matchMedia(`${COMPACT_SCREEN_QUERY} and (orientation: portrait)`).matches;
  return isPortraitPhone ? PORTRAIT_TILTED_VIEW : TILTED_VIEW;
}

/** Margens do ecrã tapadas pelo que está por cima do mapa, para o centro ficar na parte visível. */
function visiblePadding(container: HTMLElement) {
  const area = container.closest(".network-map");
  if (!area) {
    return { top: 0, right: 0, bottom: 0, left: 0 };
  }

  const bounds = area.getBoundingClientRect();
  const isShort = window.matchMedia(SHORT_SCREEN_QUERY).matches;
  const isCompact = isShort || window.matchMedia(COMPACT_SCREEN_QUERY).matches;
  const details = area.querySelector(".map-details")?.getBoundingClientRect();
  const summary = isCompact ? null : area.querySelector(".map-summary__content:not([hidden])")?.getBoundingClientRect();
  // Num tablet ao alto sobra mais mapa por baixo do resumo do que ao lado.
  const isPortrait = window.innerHeight > window.innerWidth;
  // Num ecrã pequeno, os controlos ocupam uma faixa a toda a largura do topo; num grande, só os lados.
  const topControls = isCompact ? [...area.querySelectorAll(".network-map__filters, .network-map__zoom, .map-summary__toggle")] : [];
  // Abertos, os créditos ocupam uma faixa do fundo; num ecrã baixo, custa menos espaço desviar a rede para o lado.
  const credits = isCompact ? area.querySelector(".network-map__attribution.is-open")?.getBoundingClientRect() : undefined;
  const coveredByCredits = credits?.height && !isShort ? window.innerHeight - credits.top : 0;
  // Conta do topo dos detalhes até ao fim do ecrã, incluindo o que os afasta do fundo.
  const coveredByDetails = details && isCompact && !isShort ? window.innerHeight - details.top : 0;

  return {
    top: Math.max(0, bounds.top, isPortrait ? summary?.bottom ?? 0 : 0, ...topControls.map((control) => control.getBoundingClientRect().bottom)),
    right: details && isShort ? window.innerWidth - details.left : 0,
    bottom: Math.max(0, window.innerHeight - bounds.bottom, coveredByDetails, coveredByCredits),
    left: isPortrait ? 0 : summary?.right ?? (isShort ? credits?.right : 0) ?? 0,
  };
}

/** Câmara que mostra a rede toda, ou uma linha, na parte livre do ecrã. */
export function networkCamera(container: HTMLElement, angles: ViewAngles, line = "all") {
  const covered = visiblePadding(container);
  const isCompact = window.matchMedia(`${COMPACT_SCREEN_QUERY}, ${SHORT_SCREEN_QUERY}`).matches;
  const margin = isCompact ? COMPACT_NETWORK_PADDING_PX : NETWORK_PADDING_PX;
  const zoomControls = isCompact ? null : container.closest(".network-map")?.querySelector(".network-map__zoom");
  const padding = {
    top: covered.top + margin,
    right: (zoomControls ? window.innerWidth - zoomControls.getBoundingClientRect().left : covered.right) + margin,
    bottom: covered.bottom + margin,
    left: covered.left + margin,
  };
  const tracks = line === "all" ? Object.values(lisbonTracks) : [lisbonTracks[line]];
  const points = tracks.flatMap((track) => track.points);

  return {
    ...angles,
    ...fitCamera(points, {
      ...angles,
      width: container.clientWidth,
      height: container.clientHeight,
      padding,
      verticalFieldOfView: VERTICAL_FIELD_OF_VIEW,
    }),
    padding,
  };
}

function cameraDuration(duration = CAMERA_DURATION_MS): number {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : duration;
}

function currentAngles(map: MapLibreMap): ViewAngles {
  return { pitch: map.getPitch(), bearing: map.getBearing() };
}

/** Movimentos da câmara: aproximar, seguir um comboio, ver a rede e alternar entre 3D e 2D. */
export function useMapCamera(map: MapLibreMap | null, { startsOnNetwork }: { startsOnNetwork: boolean }) {
  const followedTrainRef = useRef<string | null>(null);
  const isPointerDownRef = useRef(false);
  /** Ângulos para onde a câmara está a rodar, para outro movimento a meio não a deixar inclinada pela metade. */
  const targetAnglesRef = useRef<ViewAngles | null>(null);
  /** Enquanto ninguém mexer, a linha enquadrada ("all" é a rede) volta a sê-lo quando o ecrã muda de tamanho. */
  const framedLineRef = useRef<string | null>(startsOnNetwork ? "all" : null);
  const [isTilted, setIsTilted] = useState(true);
  const [zoom, setZoom] = useState<number | null>(null);

  const easeTo = useCallback((options: EaseToOptions) => {
    if (!map) {
      return;
    }
    const angles = targetAnglesRef.current;
    map.easeTo({ duration: cameraDuration(), ...angles, ...options });
    // O `moveend` do movimento interrompido já limpou os ângulos.
    targetAnglesRef.current = map.isMoving() ? angles : null;
  }, [map]);

  const moveTo = useCallback((center: Coordinate, minimumZoom: number) => {
    if (!map) {
      return;
    }
    framedLineRef.current = null;
    easeTo({
      center,
      zoom: Math.max(map.getZoom(), minimumZoom),
      padding: visiblePadding(map.getContainer()),
    });
  }, [map, easeTo]);

  /** Aproxima de um ponto, deixando de seguir o comboio que estivesse a seguir. */
  const focusPoint = useCallback((center: Coordinate) => {
    followedTrainRef.current = null;
    moveTo(center, STATION_ZOOM);
  }, [moveTo]);

  const startFollowing = useCallback((trainId: string, center: Coordinate) => {
    followedTrainRef.current = trainId;
    moveTo(center, TRAIN_ZOOM);
  }, [moveTo]);

  const stopFollowing = useCallback(() => {
    followedTrainRef.current = null;
  }, []);

  /** Enquadra uma linha, ou a rede toda, deixando de seguir o comboio. */
  const showLine = useCallback((line: string) => {
    if (!map) {
      return;
    }
    followedTrainRef.current = null;
    framedLineRef.current = line;
    easeTo(networkCamera(map.getContainer(), targetAnglesRef.current ?? currentAngles(map), line));
  }, [map, easeTo]);

  const followTrain = useCallback((trainId: string, coordinate: Coordinate) => {
    // `setCenter` interrompe os gestos em curso, por isso espera que o mapa fique livre.
    const isBusy = !map || isPointerDownRef.current || map.isMoving();
    if (followedTrainRef.current !== trainId || isBusy) {
      return;
    }
    const center = map.getCenter();
    if (center.lng !== coordinate[0] || center.lat !== coordinate[1]) {
      map.setCenter(coordinate);
    }
  }, [map]);

  useEffect(() => {
    if (!map) {
      return;
    }

    const canvasContainer = map.getCanvasContainer();
    function handlePointerDown() {
      isPointerDownRef.current = true;
    }
    function handlePointerUp() {
      isPointerDownRef.current = false;
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key.startsWith("Arrow")) {
        stopFollowing();
      }
    }
    function handleZoomEnd() {
      setZoom(map?.getZoom() ?? null);
    }

    function handleMoveStart(event: MapLibreEvent) {
      // Só os gestos e o teclado trazem o evento que lhes deu origem.
      if (event.originalEvent) {
        framedLineRef.current = null;
        // O gesto pode ter parado a mudança entre 3D e 2D a meio.
        setIsTilted((map?.getPitch() ?? 0) >= TILTED_MINIMUM_PITCH);
      }
    }
    function handleMoveEnd() {
      targetAnglesRef.current = null;
    }
    function handlePitchEnd() {
      const pitch = targetAnglesRef.current?.pitch ?? map?.getPitch() ?? 0;
      setIsTilted(pitch >= TILTED_MINIMUM_PITCH);
    }
    function reframe() {
      const container = map?.getContainer();
      // Escondido ou já retirado da página, o mapa não tem tamanho e não há câmara que enquadre a rede.
      const framedLine = framedLineRef.current;
      if (map && container?.clientWidth && container.clientHeight && framedLine) {
        map.jumpTo(networkCamera(container, targetAnglesRef.current ?? currentAngles(map), framedLine));
      }
    }

    // Criado durante a hidratação, o mapa mediu os controlos com o resumo ainda aberto e os créditos escondidos.
    reframe();
    map.on("dragstart", stopFollowing);
    map.on("movestart", handleMoveStart);
    map.on("moveend", handleMoveEnd);
    map.on("pitchend", handlePitchEnd);
    map.on("resize", reframe);
    map.on("zoomend", handleZoomEnd);
    canvasContainer.addEventListener("pointerdown", handlePointerDown);
    canvasContainer.addEventListener("keydown", handleKeyDown);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerUp);

    return () => {
      map.off("dragstart", stopFollowing);
      map.off("movestart", handleMoveStart);
      map.off("moveend", handleMoveEnd);
      map.off("pitchend", handlePitchEnd);
      map.off("resize", reframe);
      map.off("zoomend", handleZoomEnd);
      canvasContainer.removeEventListener("pointerdown", handlePointerDown);
      canvasContainer.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerUp);
    };
  }, [map, stopFollowing]);

  function zoomBy(levels: number) {
    if (map) {
      framedLineRef.current = null;
      easeTo({ zoom: map.getZoom() + levels, duration: cameraDuration(ZOOM_DURATION_MS) });
    }
  }

  function toggleTilt() {
    if (!map) {
      return;
    }
    const angles = isTilted ? FLAT_VIEW : tiltedView();
    targetAnglesRef.current = angles;
    setIsTilted(!isTilted);
    const framedLine = framedLineRef.current;
    easeTo(framedLine ? networkCamera(map.getContainer(), angles, framedLine) : angles);
  }

  const currentZoom = zoom ?? map?.getZoom() ?? null;

  return {
    isTilted,
    canZoomIn: currentZoom !== null && currentZoom < MAXIMUM_ZOOM,
    canZoomOut: currentZoom !== null && currentZoom > MINIMUM_ZOOM,
    zoomIn: () => zoomBy(1),
    zoomOut: () => zoomBy(-1),
    showNetwork: () => showLine("all"),
    showLine,
    toggleTilt,
    focusPoint,
    startFollowing,
    stopFollowing,
    followTrain,
  };
}
