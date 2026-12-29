// @vitest-environment jsdom

import { cleanup, createEvent, fireEvent, render, screen } from "@testing-library/react";
import type { Map as MapLibreMap, Marker } from "maplibre-gl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { liveTrainsFromPayload } from "@/app/(metro)/[network]/mapa/lib/live-map";
import { StationMarker, TrainMarker } from "@/app/(metro)/[network]/mapa/ui/MapMarkers";
import { getNetworkById } from "@/app/lib/metro/config";

vi.mock("maplibre-gl", () => ({
  Marker: class {
    private readonly element: HTMLElement;

    constructor({ element }: { element: HTMLElement }) {
      this.element = element;
    }

    setLngLat() {
      return this;
    }

    addTo() {
      document.body.append(this.element);
      return this;
    }

    remove() {
      this.element.remove();
    }
  },
}));

const network = getNetworkById("lisbon");
const station = network.stations.find((candidate) => candidate.code === "MP")!;
const [train] = liveTrainsFromPayload(
  { resposta: [{ stop_id: "MP", linha: "Amarela", destino: "OD", comboio: "1A", tempoChegada1: 0 }] },
  network,
);
const FAR_ZOOM = 11;
const NEAR_ZOOM = 15;
const TAP = { x: 100, y: 100 };
const STATION_DISTANCE_PX = 10;
const onSelectStation = vi.fn();
const onSelectTrain = vi.fn();

function placeAt(element: HTMLElement, center: { x: number; y: number }) {
  element.getBoundingClientRect = () => new DOMRect(center.x - 22, center.y - 22, 44, 44);
}

/** Um comboio mesmo no ponto tocado e, 10 px ao lado, uma estação; o comboio está por cima. */
function renderOverlappingMarkers(zoom: number) {
  const map = {
    getZoom: () => zoom,
    getContainer: () => document.body,
    project: () => ({ x: 0, y: 0 }),
  } as unknown as MapLibreMap;
  const markersRef = { current: new Map<string, Marker>() };
  render(
    <>
      <StationMarker map={map} station={station} selected={false} onSelect={onSelectStation} onKeyboardFocus={vi.fn()} />
      <TrainMarker
        map={map}
        train={train}
        selected={false}
        markersRef={markersRef}
        getCoordinate={() => [0, 0]}
        onSelect={onSelectTrain}
        onKeyboardFocus={vi.fn()}
      />
    </>,
  );
  const stationButton = screen.getByRole("button", { name: `Estação ${station.name}` });
  const trainButton = screen.getByRole("button", { name: "Amarela, sentido Odivelas" });
  placeAt(stationButton, { x: TAP.x + STATION_DISTANCE_PX, y: TAP.y });
  placeAt(trainButton, TAP);
  document.elementsFromPoint = () => [trainButton, stationButton, document.body];

  return { stationButton, trainButton };
}

function click(button: HTMLElement, detail: number) {
  fireEvent(button, createEvent.click(button, { detail, clientX: TAP.x, clientY: TAP.y }));
}

beforeEach(() => vi.clearAllMocks());

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(document, "elementsFromPoint");
});

describe("clique em marcadores sobrepostos", () => {
  it("ao longe, um toque num comboio junto a uma estação abre a estação uma só vez e dá-lhe o foco", () => {
    const { stationButton, trainButton } = renderOverlappingMarkers(FAR_ZOOM);

    click(trainButton, 1);

    expect(onSelectStation).toHaveBeenCalledExactlyOnceWith(station);
    expect(onSelectTrain).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(stationButton);
  });

  it("ao perto, o mesmo toque abre o comboio, mesmo que a estação o receba", () => {
    const { stationButton, trainButton } = renderOverlappingMarkers(NEAR_ZOOM);

    click(stationButton, 1);

    expect(onSelectTrain).toHaveBeenCalledExactlyOnceWith(train);
    expect(onSelectStation).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(trainButton);
  });

  it("com o teclado, abre sempre o marcador que tem o foco", () => {
    const { trainButton } = renderOverlappingMarkers(FAR_ZOOM);

    click(trainButton, 0);

    expect(onSelectTrain).toHaveBeenCalledExactlyOnceWith(train);
    expect(onSelectStation).not.toHaveBeenCalled();
  });
});
