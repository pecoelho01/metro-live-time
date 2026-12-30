import { describe, expect, it } from "vitest";
import {
  mapFrameForPoints,
  mapMarkerScale,
  mapZoomFromPinch,
  mapZoomFromWheel,
  mapZoomToFit,
  MAXIMUM_MAP_ZOOM,
  MINIMUM_MAP_ZOOM,
  scrollPositionAfterZoom,
  scrollPositionToCenter,
  shouldZoomMapWithWheel,
  stationLabelLevel,
  stepMapZoom,
} from "@/app/(metro)/[network]/mapa/lib/map-interactions";

describe("interações do mapa", () => {
  it("enquadra os pontos centrados, sem descer do zoom que enche a área", () => {
    const points = [{ x: 100, y: 200 }, { x: 980, y: 200 }];
    const viewport = { width: 500, height: 400 };

    expect(mapFrameForPoints(points, viewport, 0.2)).toEqual({ zoom: 0.5, scroll: { left: 20, top: 0 } });
    expect(mapFrameForPoints(points, viewport, 1)).toEqual({ zoom: 1, scroll: { left: 290, top: 0 } });
  });

  it("limita o zoom de gestos extremos aos valores suportados", () => {
    expect(mapZoomFromWheel(MAXIMUM_MAP_ZOOM, -10_000)).toBe(MAXIMUM_MAP_ZOOM);
    expect(mapZoomFromWheel(MINIMUM_MAP_ZOOM, 10_000)).toBe(MINIMUM_MAP_ZOOM);
  });

  describe("roda do rato e trackpad", () => {
    it.each([
      ["pinça ou Ctrl + roda", { ctrlKey: true, deltaY: -4, wheelDelta: 12 }],
      ["Cmd + roda", { metaKey: true, deltaY: 40, wheelDelta: -120 }],
      ["Ctrl + Shift + roda", { ctrlKey: true, shiftKey: true, deltaY: 100, wheelDelta: -120 }],
      ["roda no Chromium em Windows", { deltaY: 100, wheelDelta: -120 }],
      ["roda no Chromium em Windows com a página a 110%", { deltaY: 90.9, wheelDelta: -109 }],
      ["roda no Chromium em Linux", { deltaY: 120, wheelDelta: -120 }],
      ["roda lenta no Chromium em macOS", { deltaY: 4.000244140625, wheelDelta: -120 }],
      ["roda lenta no Safari", { deltaY: -3.9996337890625, wheelDelta: 11 }],
      ["roda rápida no Safari", { deltaY: -91.99951171875, wheelDelta: 275 }],
      ["roda no Firefox, em linhas", { deltaMode: 1, deltaY: 3, wheelDelta: -120 }],
      ["roda grande sem wheelDelta", { deltaY: 100 }],
    ])("faz zoom: %s", (_description, gesture) => {
      expect(shouldZoomMapWithWheel(wheelGesture(gesture))).toBe(true);
    });

    it.each([
      ["deslize lento", { deltaY: 4, wheelDelta: -12 }],
      ["deslize de 40 px com wheelDelta múltiplo de 120", { deltaY: 40, wheelDelta: -120 }],
      ["deslize rápido", { deltaY: 85, wheelDelta: -255 }],
      ["deslize muito rápido", { deltaY: -240, wheelDelta: 720 }],
      ["deslize rápido com a página a 110%", { deltaY: 90.909, wheelDelta: -272 }],
      ["deslize rápido no Chromium em Windows", { deltaY: 85, wheelDelta: -85 }],
      ["deslize rápido no ChromeOS", { deltaY: 106, wheelDelta: -240 }],
      ["deslize na diagonal", { deltaX: 18, deltaY: 24, wheelDelta: -72 }],
      ["deslize na horizontal", { deltaX: 40, wheelDelta: -120 }],
      ["Shift + roda", { shiftKey: true, deltaY: 100, wheelDelta: -120 }],
      ["Shift + roda no Firefox, em linhas", { shiftKey: true, deltaMode: 1, deltaY: 3, wheelDelta: -120 }],
    ])("desloca: %s", (_description, gesture) => {
      expect(shouldZoomMapWithWheel(wheelGesture(gesture))).toBe(false);
    });
  });

  it("mantém o ponto sob o cursor estável ao ampliar e reduzir", () => {
    const zoomedInScroll = scrollPositionAfterZoom({
      currentScroll: 200,
      currentZoom: 1,
      nextZoom: 2,
      viewportCoordinate: 300,
    });
    const zoomedOutScroll = scrollPositionAfterZoom({
      currentScroll: zoomedInScroll,
      currentZoom: 2,
      nextZoom: 1,
      viewportCoordinate: 300,
    });

    expect(zoomedInScroll).toBe(700);
    expect(zoomedOutScroll).toBe(200);
  });

  it("não produz posições negativas junto à origem do mapa", () => {
    expect(scrollPositionAfterZoom({
      currentScroll: 0,
      currentZoom: 2,
      nextZoom: 0.75,
      viewportCoordinate: 400,
    })).toBe(0);
  });

  it("amplia e reduz pelos botões com o mesmo fator e respeita os limites", () => {
    expect(stepMapZoom(1, "in")).toBe(1.4);
    expect(stepMapZoom(1.4, "out")).toBe(1);
    expect(stepMapZoom(MAXIMUM_MAP_ZOOM, "in")).toBe(MAXIMUM_MAP_ZOOM);
    expect(stepMapZoom(MINIMUM_MAP_ZOOM, "out")).toBe(MINIMUM_MAP_ZOOM);
  });

  it("acompanha a distância entre os dedos na pinça", () => {
    expect(mapZoomFromPinch(1, 100, 200)).toBe(2);
    expect(mapZoomFromPinch(1, 200, 100)).toBe(0.5);
    expect(mapZoomFromPinch(2, 100, 1_000)).toBe(MAXIMUM_MAP_ZOOM);
    expect(mapZoomFromPinch(1.2, 0, 100)).toBe(1.2);
  });

  it("enquadra o mapa preenchendo o ecrã ou mostrando a rede inteira", () => {
    const phone = { width: 370, height: 614 };
    const map = { width: 1_240, height: 1_133 };

    expect(mapZoomToFit(phone, map, "cover")).toBe(0.542);
    expect(mapZoomToFit(phone, map, "contain")).toBe(0.298);
    expect(mapZoomToFit({ width: 200, height: 200 }, map, "contain")).toBe(MINIMUM_MAP_ZOOM);
    expect(mapZoomToFit({ width: 0, height: 0 }, map, "cover")).toBe(1);
  });

  it("centra um ponto do mapa no ecrã sem posições negativas", () => {
    expect(scrollPositionToCenter({ x: 600, y: 400 }, 0.5, { width: 200, height: 100 }))
      .toEqual({ left: 200, top: 150 });
    expect(scrollPositionToCenter({ x: 10, y: 10 }, 1, { width: 200, height: 100 }))
      .toEqual({ left: 0, top: 0 });
  });

  it("aumenta os marcadores com o mapa reduzido, até um limite", () => {
    expect(mapMarkerScale(2)).toBe(1);
    expect(mapMarkerScale(1)).toBe(1);
    expect(mapMarkerScale(0.8)).toBe(1.25);
    expect(mapMarkerScale(0.2)).toBe(1.8);
  });

  it("mostra mais nomes de estações à medida que o zoom aumenta", () => {
    expect(stationLabelLevel(0.5)).toBe("none");
    expect(stationLabelLevel(0.8)).toBe("interchanges");
    expect(stationLabelLevel(1.6)).toBe("all");
  });
});

type WheelGesture = Parameters<typeof shouldZoomMapWithWheel>[0];

function wheelGesture(gesture: Partial<WheelGesture>): WheelGesture {
  return { ctrlKey: false, deltaMode: 0, deltaX: 0, deltaY: 0, metaKey: false, shiftKey: false, ...gesture };
}
