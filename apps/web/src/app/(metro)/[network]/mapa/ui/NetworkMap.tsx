"use client";

import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import {
  liveDataStatus,
  liveStatusMessage,
  type LiveDataStatus,
} from "@/app/(metro)/[network]/mapa/lib/live-data-status";
import { liveTrainProgress, type LiveTrain } from "@/app/(metro)/[network]/mapa/lib/live-map";
import { createMapProjection } from "@/app/(metro)/[network]/mapa/lib/map-projection";
import { useLiveNetworkMap } from "@/app/(metro)/[network]/mapa/hooks/useLiveNetworkMap";
import { loadNetworkMap3D } from "@/app/(metro)/[network]/mapa/ui/load-network-map-3d";
import { MapDetailsPanel, unavailableTrainMessage } from "@/app/(metro)/[network]/mapa/ui/MapDetails";
import { MapLineStatus } from "@/app/(metro)/[network]/mapa/ui/MapLineStatus";
import { MapSummary, useMapSummary } from "@/app/(metro)/[network]/mapa/ui/MapSummary";
import type { NetworkConfig, Station } from "@/app/lib/metro/types";

const NetworkMapDiagram = dynamic(
  () => import("@/app/(metro)/[network]/mapa/ui/NetworkMapDiagram")
    .then((module) => module.NetworkMapDiagram),
  {
    ssr: false,
    loading: () => (
      <div className="network-map__scroller map-diagram-loading" role="status">
        A preparar o diagrama…
      </div>
    ),
  },
);

// Carregado à parte, para o MapLibre e o seu CSS não irem para outras páginas.
const NetworkMap3D = dynamic(loadNetworkMap3D, {
  ssr: false,
  loading: () => <div className="map-3d-loading" role="status">A preparar o mapa 3D…</div>,
});

export function NetworkMap({ network }: { network: NetworkConfig }) {
  if (network.id !== "lisbon") {
    return <UnavailableMap />;
  }

  return <LiveNetworkMap network={network} />;
}

function LiveNetworkMap({ network }: { network: NetworkConfig }) {
  const searchParams = useSearchParams();
  const followedTrainId = searchParams.get("comboio") || "";
  const preferredStationCode = searchParams.get("estacao") || "";
  const liveMap = useLiveNetworkMap(network, followedTrainId, preferredStationCode);
  const summary = useMapSummary();
  const { isMap3DUnavailable, showDiagram } = useMap3DFallback();
  const detailsOriginRef = useRef<Element | null>(null);
  const activeTrains = liveMap.trains.filter((train) => liveTrainProgress(train, liveMap.now) !== null);
  const visibleTrains = activeTrains.filter((train) => lineIsVisible(train.line, liveMap.lineFilter));
  const { selectTrain: chooseTrain, selectStation: chooseStation, loading, error, isClosed, updatedAt } = liveMap;
  const trainCount = activeTrains.length;
  // Sem comboios, confirmar o horário percorre todas as estações: não se repete a cada passo da animação.
  const dataStatus = useMemo(
    () => liveDataStatus({ loading, error, isClosed, updatedAt, trainCount, network }),
    [loading, error, isClosed, updatedAt, trainCount, network],
  );
  // Os dois avisos ocupam o mesmo sítio: o do comboio perdido só cede a uma falha do tempo real.
  const isLostTrainShown = liveMap.hasLostTrain && !error;
  const { isCompact, setOpen: setSummaryOpen } = summary;

  // Num ecrã pequeno, os detalhes e o resumo não cabem os dois.
  const selectTrain = useCallback((train: LiveTrain) => {
    detailsOriginRef.current = document.activeElement;
    if (isCompact) setSummaryOpen(false);
    chooseTrain(train);
  }, [chooseTrain, isCompact, setSummaryOpen]);

  const selectStation = useCallback((station: Station) => {
    detailsOriginRef.current = document.activeElement;
    if (isCompact) setSummaryOpen(false);
    chooseStation(station);
  }, [chooseStation, isCompact, setSummaryOpen]);

  const hasOpenDetails = Boolean(liveMap.selectedTrain || liveMap.selectedStation || liveMap.isTrainUnavailable);
  useCloseOnEscape(hasOpenDetails, closeDetails);

  function toggleSummary() {
    if (isCompact && !summary.isOpen) liveMap.clearSelection();
    setSummaryOpen(!summary.isOpen);
  }

  function closeDetails() {
    liveMap.clearSelection();

    const origin = detailsOriginRef.current;
    if (origin instanceof SVGElement || origin instanceof HTMLElement) {
      // Sem scroll, para o mapa não saltar se tiver sido arrastado com os detalhes abertos.
      origin.focus({ preventScroll: true });
    }
  }

  return (
    <section id="mapView" className="view active map-full">
      <section className="results visible map-results">
        <div className="section-heading">
          <p className="eyebrow">Mapa da rede</p>
          <h2>Mapa em tempo real</h2>
        </div>

        <div className={`network-map${isMap3DUnavailable ? " network-map--diagram" : " network-map--3d"}`}>
          <div className="network-map__notices">
            <MapLineStatus />
            <MapStatus status={isLostTrainShown ? "live" : dataStatus} updatedAt={updatedAt} visibleTrainCount={visibleTrains.length} />
            <div role="status">
              {isLostTrainShown ? (
                <div className="network-map__status">O comboio que seguia deixou de ter dados.</div>
              ) : null}
            </div>
          </div>
          <p className="map-announcer" role="status">
            {liveMap.isTrainUnavailable ? unavailableTrainMessage(liveMap.selectedStation) : ""}
          </p>
          <LineFilters network={network} selectedLine={liveMap.lineFilter} onSelectLine={liveMap.selectLine} />
          <MapSummary
            network={network}
            trainCount={visibleTrains.length}
            selectedLine={liveMap.lineFilter}
            status={dataStatus}
            updatedAt={updatedAt}
            isOpen={summary.isOpen}
            onToggle={toggleSummary}
          />
          {isMap3DUnavailable ? (
            <DiagramMap
              network={network}
              liveMap={liveMap}
              visibleTrains={visibleTrains}
              preferredStationCode={preferredStationCode}
              onSelectTrain={selectTrain}
              onSelectStation={selectStation}
            />
          ) : (
            <NetworkMap3D
              network={network}
              trains={liveMap.trains}
              lineFilter={liveMap.lineFilter}
              lineToFrame={liveMap.lineToFrame}
              selectedTrainId={liveMap.selectedTrain?.id ?? null}
              selectedStationCode={liveMap.selectedStation?.code ?? null}
              preferredStationCode={preferredStationCode}
              onSelectTrain={selectTrain}
              onSelectStation={selectStation}
              onUnavailable={showDiagram}
            />
          )}
          <MapDetailsPanel network={network} liveMap={liveMap} status={dataStatus} onClose={closeDetails} />
        </div>
      </section>
    </section>
  );
}

/** Escape fecha os detalhes, exceto quando pertence a um diálogo, a um menu ou a um campo. */
function useCloseOnEscape(isOpen: boolean, onClose: () => void) {
  const handleKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.key === "Escape" && !event.defaultPrevented && !isEscapeTaken()) {
      onClose();
    }
  });

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const listener = (event: KeyboardEvent) => handleKeyDown(event);
    document.addEventListener("keydown", listener);
    return () => document.removeEventListener("keydown", listener);
  }, [isOpen]);
}

function isEscapeTaken(): boolean {
  if (document.activeElement?.matches("input, textarea, select, [contenteditable='true']")) {
    return true;
  }

  const overlays = document.querySelectorAll("dialog[open], [role='dialog'], [role='menu'], [aria-modal='true']");
  // Sem retângulos, o elemento está escondido.
  return [...overlays].some((overlay) => overlay.getClientRects().length > 0);
}

/** Troca para o diagrama quando o mapa 3D falha e volta a tentar se ele já tinha funcionado neste dispositivo. */
function useMap3DFallback() {
  const [isMap3DUnavailable, setIsMap3DUnavailable] = useState(false);
  // Não volta a `false`: uma tentativa ainda sem rede não pode impedir as seguintes.
  const [hasWorked, setHasWorked] = useState(false);
  const showDiagram = useCallback((canRecover: boolean) => {
    setIsMap3DUnavailable(true);
    if (canRecover) setHasWorked(true);
  }, []);
  const canRecover = isMap3DUnavailable && hasWorked;

  useEffect(() => {
    if (!canRecover) {
      return;
    }
    function retry() {
      if (!document.hidden) {
        setIsMap3DUnavailable(false);
      }
    }
    document.addEventListener("visibilitychange", retry);
    window.addEventListener("online", retry);
    return () => {
      document.removeEventListener("visibilitychange", retry);
      window.removeEventListener("online", retry);
    };
  }, [canRecover]);

  return { isMap3DUnavailable, showDiagram };
}

function DiagramMap({ network, liveMap, visibleTrains, preferredStationCode, onSelectTrain, onSelectStation }: {
  network: NetworkConfig;
  liveMap: ReturnType<typeof useLiveNetworkMap>;
  visibleTrains: LiveTrain[];
  preferredStationCode: string;
  onSelectTrain: (train: LiveTrain) => void;
  onSelectStation: (station: Station) => void;
}) {
  const projection = useMemo(() => createMapProjection(network), [network]);
  const visibleLines = Object.entries(network.lineRoutes).filter(
    ([line]) => lineIsVisible(line, liveMap.lineFilter),
  );
  const visibleStations = network.stations.filter((station) => (
    projection.points[station.code]
    && station.lines.some((line) => lineIsVisible(line, liveMap.lineFilter))
  ));

  return (
    <>
      <NetworkMapDiagram
        network={network}
        projection={projection}
        visibleLines={visibleLines}
        visibleStations={visibleStations}
        visibleTrains={visibleTrains}
        lineToFrame={liveMap.lineToFrame}
        selectedTrain={liveMap.selectedTrain}
        selectedStationCode={liveMap.selectedStation?.code ?? null}
        initialFocusPoint={projection.points[preferredStationCode] ?? null}
        now={liveMap.now}
        onSelectTrain={onSelectTrain}
        onSelectStation={onSelectStation}
      />
      <p className="network-map__attribution">
        Mapa ©{" "}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
          OpenStreetMap
        </a>
      </p>
    </>
  );
}

function MapStatus({ status, updatedAt, visibleTrainCount }: {
  status: LiveDataStatus;
  updatedAt: Date | null;
  visibleTrainCount: number;
}) {
  // O contador já aparece no resumo; o estado só ocupa o mapa quando há algo a dizer.
  const isIdle = status === "live";

  return (
    <div className={`network-map__status${isIdle ? " network-map__status--idle" : ""}`} role="status">
      {liveStatusMessage(status, updatedAt, visibleTrainCount)}
    </div>
  );
}

function LineFilters({ network, selectedLine, onSelectLine }: {
  network: NetworkConfig;
  selectedLine: string;
  onSelectLine: (line: string) => void;
}) {
  return (
    <div
      className="network-map__filters"
      aria-label="Filtrar linhas do mapa"
    >
      {["all", ...network.statusLines].map((line) => (
        <button
          type="button"
          className={selectedLine === line ? "active" : ""}
          aria-pressed={selectedLine === line}
          key={line}
          onClick={() => onSelectLine(line)}
        >
          {line === "all" ? null : (
            <span
              className={`network-map__filter-dot ${network.lineClass[line] || ""}`}
            />
          )}
          <span>{line === "all" ? "Todas" : line}</span>
        </button>
      ))}
    </div>
  );
}

function UnavailableMap() {
  return (
    <section id="mapView" className="view active">
      <section className="results visible map-results">
        <div className="section-heading">
          <p className="eyebrow">Mapa da rede</p>
          <h2>Diagrama do metro</h2>
        </div>
        <div className="network-map">
          <div className="map-empty">
            O mapa em tempo real está disponível apenas para o Metro de Lisboa.
          </div>
        </div>
      </section>
    </section>
  );
}

function lineIsVisible(line: string, selectedLine: string): boolean {
  return selectedLine === "all" || line === selectedLine;
}
