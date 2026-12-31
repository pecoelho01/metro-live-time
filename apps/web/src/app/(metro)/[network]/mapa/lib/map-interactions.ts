// Limite absoluto; o mínimo efetivo é o zoom em que o mapa ainda enche a área (ver useMapPanAndZoom).
export const MINIMUM_MAP_ZOOM = 0.2;
export const MAXIMUM_MAP_ZOOM = 2.4;
/** Fator multiplicativo dos botões e do teclado: o mesmo passo parece igual com o mapa pequeno ou grande. */
export const MAP_ZOOM_STEP_FACTOR = 1.4;

// Abaixo de 1, os marcadores crescem para não ficarem minúsculos nem impossíveis de tocar.
const MAXIMUM_MARKER_SCALE = 1.8;
const INTERCHANGE_LABELS_MINIMUM_ZOOM = 0.8;
const ALL_LABELS_MINIMUM_ZOOM = 1.6;

const MAXIMUM_WHEEL_ZOOM_CHANGE = 0.24;
const WHEEL_ZOOM_SENSITIVITY = 0.002;
const MOUSE_WHEEL_PIXEL_THRESHOLD = 80;
const WHEEL_DELTA_PER_NOTCH = 120;
// Num trackpad, o browser calcula o wheelDelta a partir dos píxeis, sempre na mesma proporção:
// 3 no macOS e no Firefox, 1 no Chromium em Windows e Linux e 120/53 no ChromeOS.
const TRACKPAD_WHEEL_DELTA_PER_PIXEL = [3, 1, 120 / 53];
const MAC_WHEEL_STEP_PX = 4;
const MINIMUM_MAC_WHEEL_ROUNDING_PX = 0.0001;
const MAXIMUM_MAC_WHEEL_ROUNDING_PX = 0.001;

interface WheelGesture {
  ctrlKey: boolean;
  deltaMode: number;
  deltaX: number;
  deltaY: number;
  metaKey: boolean;
  shiftKey: boolean;
  wheelDelta?: number;
}

export interface MapSize {
  width: number;
  height: number;
}

export interface MapScrollPosition {
  left: number;
  top: number;
}

/** "cover" preenche o ecrã numa das dimensões; "contain" mostra o mapa inteiro. */
export type MapFitMode = "cover" | "contain";

export type StationLabelLevel = "none" | "interchanges" | "all";

interface ZoomScrollPosition {
  currentScroll: number;
  currentZoom: number;
  nextZoom: number;
  viewportCoordinate: number;
}

export function clampMapZoom(zoom: number): number {
  return Math.min(MAXIMUM_MAP_ZOOM, Math.max(MINIMUM_MAP_ZOOM, zoom));
}

export function stepMapZoom(currentZoom: number, direction: "in" | "out"): number {
  const nextZoom = direction === "in"
    ? currentZoom * MAP_ZOOM_STEP_FACTOR
    : currentZoom / MAP_ZOOM_STEP_FACTOR;
  return roundZoom(clampMapZoom(nextZoom));
}

/** Zoom da pinça: proporcional à variação da distância entre os dois dedos. */
export function mapZoomFromPinch(startZoom: number, startDistance: number, currentDistance: number) {
  if (startDistance <= 0 || currentDistance <= 0) {
    return startZoom;
  }
  return roundZoom(clampMapZoom(startZoom * (currentDistance / startDistance)));
}

export function mapZoomToFit(viewport: MapSize, map: MapSize, mode: MapFitMode): number {
  if (viewport.width <= 0 || viewport.height <= 0 || map.width <= 0 || map.height <= 0) {
    return 1;
  }

  const horizontalZoom = viewport.width / map.width;
  const verticalZoom = viewport.height / map.height;
  const fitZoom = mode === "cover"
    ? Math.max(horizontalZoom, verticalZoom)
    : Math.min(horizontalZoom, verticalZoom);
  return roundZoom(clampMapZoom(fitZoom));
}

/** Posição de scroll que põe um ponto do mapa (em coordenadas sem zoom) no centro do ecrã. */
export function scrollPositionToCenter(
  point: { x: number; y: number },
  zoom: number,
  viewport: MapSize,
): MapScrollPosition {
  return {
    left: Math.max(0, point.x * zoom - viewport.width / 2),
    top: Math.max(0, point.y * zoom - viewport.height / 2),
  };
}

// Folga à volta do que se enquadra, em píxeis do mapa sem zoom, para os terminais não ficarem na borda.
const FRAME_MARGIN = 60;

/** Zoom e scroll que mostram os pontos (em coordenadas sem zoom) centrados. */
export function mapFrameForPoints(points: Array<{ x: number; y: number }>, viewport: MapSize, minimumZoom: number) {
  const horizontal = points.map((point) => point.x);
  const vertical = points.map((point) => point.y);
  const left = Math.min(...horizontal);
  const right = Math.max(...horizontal);
  const top = Math.min(...vertical);
  const bottom = Math.max(...vertical);
  const framed = { width: right - left + 2 * FRAME_MARGIN, height: bottom - top + 2 * FRAME_MARGIN };
  const zoom = Math.max(minimumZoom, mapZoomToFit(viewport, framed, "contain"));
  const center = { x: (left + right) / 2, y: (top + bottom) / 2 };

  return { zoom, scroll: scrollPositionToCenter(center, zoom, viewport) };
}

export function mapMarkerScale(zoom: number): number {
  if (zoom <= 0) {
    return MAXIMUM_MARKER_SCALE;
  }
  return roundZoom(Math.min(MAXIMUM_MARKER_SCALE, Math.max(1, 1 / zoom)));
}

export function stationLabelLevel(zoom: number): StationLabelLevel {
  if (zoom >= ALL_LABELS_MINIMUM_ZOOM) {
    return "all";
  }
  if (zoom >= INTERCHANGE_LABELS_MINIMUM_ZOOM) {
    return "interchanges";
  }
  return "none";
}

export function mapZoomFromWheel(currentZoom: number, deltaY: number): number {
  if (deltaY === 0) {
    return currentZoom;
  }

  const direction = deltaY < 0 ? 1 : -1;
  const change = Math.min(Math.abs(deltaY) * WHEEL_ZOOM_SENSITIVITY, MAXIMUM_WHEEL_ZOOM_CHANGE);
  const nextZoom = currentZoom * (1 + direction * change);

  return roundZoom(clampMapZoom(nextZoom));
}

/**
 * Só a roda do rato (ou Ctrl/Cmd + roda, que é também como o browser envia a pinça) muda o zoom.
 * O browser não indica o dispositivo: a distinção é uma aproximação, feita a partir dos valores do evento.
 */
export function shouldZoomMapWithWheel(gesture: WheelGesture): boolean {
  if (gesture.ctrlKey || gesture.metaKey) {
    return true;
  }
  if (gesture.shiftKey || gesture.deltaY === 0) {
    return false;
  }
  if (gesture.deltaMode !== 0 || isMacMouseWheel(gesture.deltaY)) {
    return true;
  }
  if (isTrackpadWheel(gesture)) {
    return false;
  }

  const isDiscreteLegacyWheel = (
    typeof gesture.wheelDelta === "number"
    && Math.abs(gesture.wheelDelta) >= WHEEL_DELTA_PER_NOTCH
    && gesture.wheelDelta % WHEEL_DELTA_PER_NOTCH === 0
  );
  const isLargeVerticalWheel = (
    Math.abs(gesture.deltaX) < 1
    && Math.abs(gesture.deltaY) >= MOUSE_WHEEL_PIXEL_THRESHOLD
  );

  return isDiscreteLegacyWheel || isLargeVerticalWheel;
}

/** No macOS, a roda avança em múltiplos de 4 px com um resto de arredondamento (por exemplo, 4,0002 px). */
function isMacMouseWheel(deltaY: number): boolean {
  const roundingError = Math.abs(deltaY - Math.round(deltaY / MAC_WHEEL_STEP_PX) * MAC_WHEEL_STEP_PX);
  return roundingError > MINIMUM_MAC_WHEEL_ROUNDING_PX && roundingError < MAXIMUM_MAC_WHEEL_ROUNDING_PX;
}

function isTrackpadWheel({ deltaY, wheelDelta }: WheelGesture): boolean {
  if (wheelDelta === undefined) {
    return false;
  }

  const pixels = Math.abs(deltaY);
  const legacyDelta = Math.abs(wheelDelta);
  // No Chromium em Linux, cada passo da roda do rato vale 120 nas duas propriedades.
  if (legacyDelta === pixels && legacyDelta % WHEEL_DELTA_PER_NOTCH === 0) {
    return false;
  }
  // O browser corta as casas decimais do wheelDelta, daí a margem de uma unidade.
  return TRACKPAD_WHEEL_DELTA_PER_PIXEL.some((ratio) => Math.abs(legacyDelta - pixels * ratio) < 1);
}

export function scrollPositionAfterZoom({
  currentScroll,
  currentZoom,
  nextZoom,
  viewportCoordinate,
}: ZoomScrollPosition): number {
  if (currentZoom <= 0 || currentZoom === nextZoom) {
    return currentScroll;
  }

  const scaleChange = nextZoom / currentZoom;
  return Math.max(0, (currentScroll + viewportCoordinate) * scaleChange - viewportCoordinate);
}

function roundZoom(zoom: number): number {
  return Math.round(zoom * 1_000) / 1_000;
}
