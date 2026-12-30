"use client";

import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import {
  mapFrameForPoints,
  mapZoomFromPinch,
  mapZoomFromWheel,
  mapZoomToFit,
  scrollPositionAfterZoom,
  scrollPositionToCenter,
  shouldZoomMapWithWheel,
  stepMapZoom,
  type MapScrollPosition,
  type MapSize,
} from "@/app/(metro)/[network]/mapa/lib/map-interactions";
import type { ProjectedPoint } from "@/app/(metro)/[network]/mapa/lib/map-projection";

/** Distância mínima, em píxeis, para um toque contar como arrastamento e não como clique. */
const DRAG_THRESHOLD_PX = 4;
const KEYBOARD_SCROLL_PX = 48;
const KEYBOARD_FAST_SCROLL_PX = 120;
/** O Firefox indica a deslocação da roda do rato em linhas, e não em píxeis. */
const WHEEL_LINE_PX = 16;

interface PointerDrag {
  pointerId: number;
  startX: number;
  startY: number;
  scrollLeft: number;
  scrollTop: number;
}

interface PointerPinch {
  startDistance: number;
  startZoom: number;
}

interface ViewportPoint {
  x: number;
  y: number;
}

interface MapPanAndZoomOptions {
  mapSize: MapSize;
  /** Ponto (sem zoom) a centrar quando o mapa abre; sem ponto, centra a rede. */
  initialFocusPoint: ProjectedPoint | null;
}

/**
 * Gere o zoom do mapa e o deslocamento por arrastamento, pinça, roda do rato e teclado.
 * Ao abrir, enquadra o mapa no ecrã e centra o ponto pedido. O zoom nunca desce abaixo do
 * valor em que o mapa ainda enche a área: o fundo só existe à volta da rede e, abaixo disso,
 * ficava espaço vazio no contentor.
 */
export function useMapPanAndZoom({ mapSize, initialFocusPoint }: MapPanAndZoomOptions) {
  const { width: mapWidth, height: mapHeight } = mapSize;
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const [minimumZoom, setMinimumZoom] = useState(1);
  const minimumZoomRef = useRef(1);
  // O zoom e o scroll pendentes vivem também em refs: vários eventos de pinça ou roda podem
  // chegar antes de o React desenhar o zoom anterior.
  const zoomRef = useRef(1);
  const pendingScrollRef = useRef<MapScrollPosition | null>(null);
  const hasFramedRef = useRef(false);
  const pointers = usePointerGestures(zoomRef, zoomAround);

  // O scroll só pode ser ajustado depois de o SVG ser redesenhado com o novo zoom.
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    const pendingScroll = pendingScrollRef.current;
    if (!scroller || !pendingScroll) {
      return;
    }

    scroller.scrollLeft = pendingScroll.left;
    scroller.scrollTop = pendingScroll.top;
    pendingScrollRef.current = null;
  }, [zoom]);

  // O mínimo depende do tamanho da área, que muda ao rodar o telemóvel ou com a barra do browser.
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) {
      return;
    }

    function updateMinimumZoom(observedScroller: HTMLDivElement) {
      const fillZoom = mapZoomToFit(viewportSize(observedScroller), { width: mapWidth, height: mapHeight }, "cover");
      minimumZoomRef.current = fillZoom;
      setMinimumZoom(fillZoom);
    }

    const observer = new ResizeObserver(() => updateMinimumZoom(scroller));
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [mapWidth, mapHeight]);

  // Se a área cresceu (por exemplo, ao rodar o telemóvel), o zoom sobe até voltar a enchê-la.
  // Lê o ref e não o estado: o estado deste render pode ser anterior ao enquadramento inicial.
  useLayoutEffect(() => {
    if (zoomRef.current < minimumZoomRef.current) {
      zoomAroundCenter(minimumZoomRef.current);
    }
  });

  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || hasFramedRef.current) {
      return;
    }

    hasFramedRef.current = true;
    frameNetwork(initialFocusPoint ?? mapCenter(mapSize));
  });

  /** Enquadra o mapa a encher a área, centrado no ponto indicado. */
  function frameNetwork(focusPoint: ProjectedPoint) {
    const scroller = scrollerRef.current;
    if (!scroller) {
      return;
    }

    const viewport = viewportSize(scroller);
    const fillZoom = mapZoomToFit(viewport, mapSize, "cover");
    minimumZoomRef.current = fillZoom;
    setMinimumZoom(fillZoom);
    applyZoom(fillZoom, scrollPositionToCenter(focusPoint, fillZoom, viewport));
  }

  function applyZoom(nextZoom: number, nextScroll: MapScrollPosition) {
    const scroller = scrollerRef.current;
    if (scroller && nextZoom === zoomRef.current && !pendingScrollRef.current) {
      // Sem mudança de zoom não há novo render, por isso o scroll é aplicado já.
      scroller.scrollLeft = nextScroll.left;
      scroller.scrollTop = nextScroll.top;
      return;
    }

    pendingScrollRef.current = nextScroll;
    zoomRef.current = nextZoom;
    setZoom(nextZoom);
  }

  /** Muda o zoom mantendo parado o ponto do ecrã indicado (cursor, dedos ou centro). */
  function zoomAround(requestedZoom: number, anchor: ViewportPoint) {
    const scroller = scrollerRef.current;
    const currentZoom = zoomRef.current;
    const nextZoom = Math.max(minimumZoomRef.current, requestedZoom);
    if (!scroller || nextZoom === currentZoom) {
      return;
    }

    const currentScroll = pendingScrollRef.current
      ?? { left: scroller.scrollLeft, top: scroller.scrollTop };
    applyZoom(nextZoom, {
      left: scrollPositionAfterZoom({
        currentScroll: currentScroll.left,
        currentZoom,
        nextZoom,
        viewportCoordinate: anchor.x,
      }),
      top: scrollPositionAfterZoom({
        currentScroll: currentScroll.top,
        currentZoom,
        nextZoom,
        viewportCoordinate: anchor.y,
      }),
    });
  }

  function zoomAroundCenter(nextZoom: number) {
    const scroller = scrollerRef.current;
    if (!scroller) {
      return;
    }

    const viewport = viewportSize(scroller);
    zoomAround(nextZoom, { x: viewport.width / 2, y: viewport.height / 2 });
  }

  function zoomIn() {
    zoomAroundCenter(stepMapZoom(zoomRef.current, "in"));
  }

  function zoomOut() {
    zoomAroundCenter(stepMapZoom(zoomRef.current, "out"));
  }

  function recenterNetwork() {
    frameNetwork(mapCenter(mapSize));
  }

  const handleWheel = useEffectEvent((scroller: HTMLDivElement, event: WheelEvent) => {
    event.preventDefault();

    const shouldZoom = shouldZoomMapWithWheel({
      ctrlKey: event.ctrlKey,
      deltaMode: event.deltaMode,
      deltaX: event.deltaX,
      deltaY: event.deltaY,
      metaKey: event.metaKey,
      shiftKey: event.shiftKey,
      wheelDelta: legacyWheelDelta(event),
    });
    if (shouldZoom) {
      zoomAround(mapZoomFromWheel(zoomRef.current, event.deltaY), pointInViewport(scroller, event));
    } else {
      scrollWithWheel(scroller, event);
    }
  });

  // O React regista onWheel como passivo e ignora o preventDefault: o browser deslocava também o mapa ou a página.
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) {
      return;
    }

    const wheelListener = (event: WheelEvent) => handleWheel(scroller, event);
    scroller.addEventListener("wheel", wheelListener, { passive: false });
    return () => scroller.removeEventListener("wheel", wheelListener);
  }, []);

  function handleKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget) {
      return;
    }

    const movement = event.shiftKey ? KEYBOARD_FAST_SCROLL_PX : KEYBOARD_SCROLL_PX;
    const scroller = event.currentTarget;

    switch (event.key) {
      case "ArrowLeft":
        scroller.scrollBy({ left: -movement });
        break;
      case "ArrowRight":
        scroller.scrollBy({ left: movement });
        break;
      case "ArrowUp":
        scroller.scrollBy({ top: -movement });
        break;
      case "ArrowDown":
        scroller.scrollBy({ top: movement });
        break;
      case "+":
      case "=":
        zoomIn();
        break;
      case "-":
        zoomOut();
        break;
      default:
        return;
    }

    event.preventDefault();
  }

  /** Centra os pontos, inteiros se couberem no zoom que enche a área: o fundo não chega para um zoom menor. */
  function showPoints(points: ProjectedPoint[]) {
    const scroller = scrollerRef.current;
    if (!scroller || points.length === 0) {
      return;
    }

    const frame = mapFrameForPoints(points, viewportSize(scroller), minimumZoomRef.current);
    applyZoom(frame.zoom, frame.scroll);
  }

  return {
    scrollerRef,
    zoom,
    isDragging: pointers.isDragging,
    zoomIn,
    zoomOut,
    minimumZoom,
    recenterNetwork,
    showPoints,
    scrollerHandlers: {
      ...pointers.handlers,
      onKeyDown: handleKeyDown,
    },
  };
}

/**
 * Arrastar com um dedo (ou com o rato) desloca o mapa; com dois dedos, a pinça muda o zoom
 * à volta do ponto entre os dedos.
 */
function usePointerGestures(
  zoomRef: React.RefObject<number>,
  zoomAround: (nextZoom: number, anchor: ViewportPoint) => void,
) {
  const pointersRef = useRef(new Map<number, ViewportPoint>());
  const dragRef = useRef<PointerDrag | null>(null);
  const pinchRef = useRef<PointerPinch | null>(null);
  const hasDraggedRef = useRef(false);
  const [isDragging, setIsDragging] = useState(false);

  function startDrag(pointerId: number, point: ViewportPoint, scroller: HTMLDivElement) {
    dragRef.current = {
      pointerId,
      startX: point.x,
      startY: point.y,
      scrollLeft: scroller.scrollLeft,
      scrollTop: scroller.scrollTop,
    };
  }

  function handlePointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (event.pointerType === "mouse" && event.button !== 0) {
      return;
    }

    const scroller = event.currentTarget;
    const pointers = pointersRef.current;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (pointers.size === 1) {
      hasDraggedRef.current = false;
      startDrag(event.pointerId, { x: event.clientX, y: event.clientY }, scroller);
    } else if (pointers.size === 2) {
      capturePointers(scroller, pointers);
      dragRef.current = null;
      pinchRef.current = {
        startDistance: pointerDistance(pointers),
        startZoom: zoomRef.current,
      };
    }
  }

  function handlePointerMove(event: React.PointerEvent<HTMLDivElement>) {
    const pointers = pointersRef.current;
    if (!pointers.has(event.pointerId)) {
      return;
    }

    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const pinch = pinchRef.current;
    if (pinch) {
      markAsDragged();
      const nextZoom = mapZoomFromPinch(pinch.startZoom, pinch.startDistance, pointerDistance(pointers));
      zoomAround(nextZoom, pinchAnchor(event.currentTarget, pointers));
      return;
    }

    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }

    const horizontalMovement = event.clientX - drag.startX;
    const verticalMovement = event.clientY - drag.startY;
    if (Math.hypot(horizontalMovement, verticalMovement) > DRAG_THRESHOLD_PX) {
      markAsDragged();
      // A captura só começa no arrastamento: com ela ativa desde o pointerdown, o clique
      // num toque simples ia para o mapa e não para a estação ou o comboio tocados.
      capturePointers(event.currentTarget, pointers);
    }

    event.currentTarget.scrollLeft = drag.scrollLeft - horizontalMovement;
    event.currentTarget.scrollTop = drag.scrollTop - verticalMovement;
  }

  function markAsDragged() {
    hasDraggedRef.current = true;
    setIsDragging(true);
  }

  function endPointer(event: React.PointerEvent<HTMLDivElement>) {
    const pointers = pointersRef.current;
    if (!pointers.delete(event.pointerId)) {
      return;
    }

    const scroller = event.currentTarget;
    if (scroller.hasPointerCapture(event.pointerId)) {
      scroller.releasePointerCapture(event.pointerId);
    }

    if (pinchRef.current && pointers.size < 2) {
      pinchRef.current = null;
      // O dedo que fica continua a arrastar a partir da posição atual.
      const [remainingPointer] = pointers.entries();
      if (remainingPointer) {
        startDrag(remainingPointer[0], remainingPointer[1], scroller);
      }
    }

    if (pointers.size === 0) {
      finishGesture();
    }
  }

  function finishGesture() {
    dragRef.current = null;
    setIsDragging(false);

    if (hasDraggedRef.current) {
      // O clique é disparado depois do pointerup; só depois dele se limpa a marca.
      window.setTimeout(() => {
        hasDraggedRef.current = false;
      }, 0);
    }
  }

  function handleClickCapture(event: React.MouseEvent<HTMLDivElement>) {
    if (!hasDraggedRef.current) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
  }

  return {
    isDragging,
    handlers: {
      onClickCapture: handleClickCapture,
      onPointerCancel: endPointer,
      onPointerDown: handlePointerDown,
      onPointerMove: handlePointerMove,
      onPointerUp: endPointer,
    },
  };
}

function capturePointers(scroller: HTMLDivElement, pointers: Map<number, ViewportPoint>) {
  for (const pointerId of pointers.keys()) {
    if (!scroller.hasPointerCapture(pointerId)) {
      scroller.setPointerCapture(pointerId);
    }
  }
}

function viewportSize(scroller: HTMLDivElement): MapSize {
  return { width: scroller.clientWidth, height: scroller.clientHeight };
}

function mapCenter(mapSize: MapSize): ProjectedPoint {
  return { x: mapSize.width / 2, y: mapSize.height / 2 };
}

function pointInViewport(scroller: HTMLDivElement, point: { clientX: number; clientY: number }) {
  const bounds = scroller.getBoundingClientRect();
  return { x: point.clientX - bounds.left, y: point.clientY - bounds.top };
}

function pointerDistance(pointers: Map<number, ViewportPoint>): number {
  const [first, second] = [...pointers.values()];
  if (!first || !second) {
    return 0;
  }
  return Math.hypot(second.x - first.x, second.y - first.y);
}

function pinchAnchor(scroller: HTMLDivElement, pointers: Map<number, ViewportPoint>): ViewportPoint {
  const [first, second] = [...pointers.values()];
  const midpoint = second
    ? { clientX: (first.x + second.x) / 2, clientY: (first.y + second.y) / 2 }
    : { clientX: first.x, clientY: first.y };
  return pointInViewport(scroller, midpoint);
}

/** Com Shift, a roda vertical desloca o mapa na horizontal. */
function scrollWithWheel(scroller: HTMLDivElement, event: WheelEvent) {
  const pixelsPerUnit = wheelUnitInPixels(scroller, event.deltaMode);
  const horizontalDelta = event.shiftKey && event.deltaX === 0 ? event.deltaY : event.deltaX;
  const verticalDelta = event.shiftKey ? 0 : event.deltaY;
  scroller.scrollBy({ left: horizontalDelta * pixelsPerUnit, top: verticalDelta * pixelsPerUnit });
}

function wheelUnitInPixels(scroller: HTMLDivElement, deltaMode: number): number {
  switch (deltaMode) {
    case WheelEvent.DOM_DELTA_LINE:
      return WHEEL_LINE_PX;
    case WheelEvent.DOM_DELTA_PAGE:
      return scroller.clientWidth;
    default:
      return 1;
  }
}

/** `wheelDelta` é uma propriedade antiga e não normalizada que só alguns browsers expõem. */
function legacyWheelDelta(event: WheelEvent): number | undefined {
  if ("wheelDelta" in event && typeof event.wheelDelta === "number") {
    return event.wheelDelta;
  }
  return undefined;
}
