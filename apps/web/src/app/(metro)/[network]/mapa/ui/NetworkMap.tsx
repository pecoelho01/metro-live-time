"use client";

import type { Route } from "next";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { liveTrainPosition, type LiveTrain } from "@/app/(metro)/[network]/mapa/lib/live-map";
import {
  createMapProjection,
  type ProjectedPoint,
} from "@/app/(metro)/[network]/mapa/lib/map-projection";
import { useLiveNetworkMap } from "@/app/(metro)/[network]/mapa/hooks/useLiveNetworkMap";
import { ElevatorStatisticsCard } from "@/app/(metro)/[network]/mapa/ui/ElevatorStatisticsCard";
import { stationSlug } from "@/app/lib/metro/routing";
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

export function NetworkMap({ network }: { network: NetworkConfig }) {
  const searchParams = useSearchParams();
  const followedTrainId = searchParams.get("comboio") || "";
  const preferredStationCode = searchParams.get("estacao") || "";
  const liveMap = useLiveNetworkMap(network, followedTrainId, preferredStationCode);
  const [selectedStation, setSelectedStation] = useState<Station | null>(null);
  const detailsOriginRef = useRef<Element | null>(null);
  const projection = useMemo(() => createMapProjection(network), [network]);
  const initialFocusPoint = projection.points[preferredStationCode] ?? null;

  if (network.id !== "lisbon") {
    return <UnavailableMap />;
  }

  const visibleLines = Object.entries(network.lineRoutes).filter(
    ([line]) => lineIsVisible(line, liveMap.lineFilter),
  );
  const visibleStations = network.stations.filter((station) => (
    projection.points[station.code]
    && station.lines.some((line) => lineIsVisible(line, liveMap.lineFilter))
  ));
  const activeTrains = liveMap.trains.filter(
    (train) => liveTrainPosition(train, projection.points, liveMap.now) !== null,
  );
  const visibleTrains = activeTrains.filter(
    (train) => lineIsVisible(train.line, liveMap.lineFilter),
  );

  function selectTrain(train: LiveTrain) {
    detailsOriginRef.current = document.activeElement;
    setSelectedStation(null);
    liveMap.setSelectedTrain(train);
  }

  function selectStation(station: Station) {
    detailsOriginRef.current = document.activeElement;
    liveMap.setSelectedTrain(null);
    setSelectedStation(station);
  }

  function closeDetails() {
    liveMap.setSelectedTrain(null);
    setSelectedStation(null);

    const origin = detailsOriginRef.current;
    if (origin instanceof SVGElement) {
      // Sem scroll, para o mapa não saltar se tiver sido arrastado com os detalhes abertos.
      origin.focus({ preventScroll: true });
    }
  }

  return (
    <section id="mapView" className="view active">
      <section className="results visible map-results">
        <div className="section-heading">
          <p className="eyebrow">Mapa da rede</p>
          <h2>Mapa em tempo real</h2>
        </div>

        <MapDashboard
          network={network}
          trainCount={activeTrains.length}
          loading={liveMap.loading}
          error={liveMap.error}
          updatedAt={liveMap.updatedAt}
        />

        <div className="network-map">
          <MapStatus
            loading={liveMap.loading}
            error={liveMap.error}
            visibleTrainCount={visibleTrains.length}
          />
          <LineFilters
            network={network}
            selectedLine={liveMap.lineFilter}
            onSelectLine={liveMap.setLineFilter}
          />
          <NetworkMapDiagram
            network={network}
            projection={projection}
            visibleLines={visibleLines}
            visibleStations={visibleStations}
            visibleTrains={visibleTrains}
            selectedTrain={liveMap.selectedTrain}
            selectedStationCode={selectedStation?.code ?? null}
            initialFocusPoint={initialFocusPoint}
            now={liveMap.now}
            onSelectTrain={selectTrain}
            onSelectStation={selectStation}
          />
          <p className="network-map__attribution">
            Mapa ©{" "}
            <a
              href="https://www.openstreetmap.org/copyright"
              target="_blank"
              rel="noreferrer"
            >
              OpenStreetMap
            </a>
          </p>
          {liveMap.selectedTrain ? (
            <TrainDetails
              train={liveMap.selectedTrain}
              network={network}
              projection={projection.points}
              now={liveMap.now}
              onClose={closeDetails}
            />
          ) : null}
          {selectedStation ? (
            <StationDetails
              station={selectedStation}
              network={network}
              onClose={closeDetails}
            />
          ) : null}
        </div>
      </section>
    </section>
  );
}

function MapDashboard({ network, trainCount, loading, error, updatedAt }: {
  network: NetworkConfig;
  trainCount: number;
  loading: boolean;
  error: boolean;
  updatedAt: Date | null;
}) {
  return (
    <section className="map-dashboard" aria-label="Resumo operacional">
      <article className="map-dashboard-card map-dashboard-card--primary">
        <div className="map-dashboard-card__top">
          <span className="map-dashboard-card__label">
            <span className="map-live-dot" />
            Em tempo real
          </span>
          <span className="map-dashboard-card__context">Agora</span>
        </div>
        <div className="map-live-metric">
          <strong>{loading ? "–" : trainCount}</strong>
          <span>comboios</span>
        </div>
        <span className="map-dashboard-card__meta">
          {mapUpdateLabel(error, updatedAt)}
        </span>
      </article>

      <ElevatorStatisticsCard />

      <article className="map-dashboard-card map-dashboard-card--wide map-dashboard-card--frequency">
        <div className="map-dashboard-card__top">
          <span className="map-dashboard-card__label">
            Frequência esperada
          </span>
        </div>
        <div className="map-frequency-grid">
          {network.statusLines.map((line) => (
            <span className="map-frequency-pill" key={line}>
              <span
                className={`network-map__filter-dot ${network.lineClass[line] || ""}`}
              />
              <strong>{network.lineHeadwayMinutes[line]} m</strong>
              <small>{line}</small>
            </span>
          ))}
        </div>
      </article>
    </section>
  );
}

function MapStatus({ loading, error, visibleTrainCount }: {
  loading: boolean;
  error: boolean;
  visibleTrainCount: number;
}) {
  let message = `${visibleTrainCount} comboios visíveis`;
  if (loading) {
    message = "A carregar comboios em tempo real…";
  } else if (error) {
    message = "Não foi possível carregar os comboios em tempo real.";
  }
  // Em mobile, o contador já aparece no resumo; o estado só ocupa o mapa quando há algo a dizer.
  const isIdle = !loading && !error;

  return (
    <div className={`network-map__status${isIdle ? " network-map__status--idle" : ""}`} role="status">
      {message}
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
          <span>{line === "all" ? "Todos" : line}</span>
        </button>
      ))}
    </div>
  );
}

function TrainDetails({ train, network, projection, now, onClose }: {
  train: LiveTrain;
  network: NetworkConfig;
  projection: Record<string, ProjectedPoint>;
  now: number;
  onClose: () => void;
}) {
  const position = liveTrainPosition(train, projection, now);
  const station = network.stations.find(
    (candidate) => candidate.code === position?.nextStationCode,
  );

  return (
    <aside className="map-details" aria-label="Detalhes do metro">
      <MapDetailsHeader title="Detalhes do metro" onClose={onClose} />
      <dl>
        <div>
          <dt>Sentido</dt>
          <dd>{train.direction}</dd>
        </div>
        <div>
          <dt>Linha</dt>
          <dd>{train.line}</dd>
        </div>
        <div>
          <dt>Próxima estação</dt>
          <dd>{station?.name}</dd>
        </div>
        <div>
          <dt>Estado</dt>
          <dd>{position?.stopped ? "Na estação" : "Em movimento"}</dd>
        </div>
      </dl>
    </aside>
  );
}

function StationDetails({ station, network, onClose }: {
  station: Station;
  network: NetworkConfig;
  onClose: () => void;
}) {
  const stationUrl = (`/${network.slug}/estacoes/${stationSlug(station, network)}`) as Route;

  return (
    <aside className="map-details" aria-label={`Estação ${station.name}`}>
      <MapDetailsHeader title={station.name} onClose={onClose} />
      <ul className="map-details__lines" aria-label="Linhas">
        {station.lines.map((line) => (
          <li key={line}>
            <span className={`network-map__filter-dot ${network.lineClass[line] || ""}`} />
            {line}
          </li>
        ))}
      </ul>
      <Link className="map-details__action" href={stationUrl}>
        Ver tempos de espera
      </Link>
    </aside>
  );
}

function MapDetailsHeader({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <div className="map-details__top">
      <strong>{title}</strong>
      <button className="map-details__close" type="button" aria-label="Fechar detalhes" onClick={onClose}>
        ×
      </button>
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

function mapUpdateLabel(error: boolean, updatedAt: Date | null): string {
  if (error) {
    return "Não foi possível atualizar";
  }
  if (!updatedAt) {
    return "A ligar ao tempo real";
  }

  const time = updatedAt.toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" });
  return `Atualizado às ${time}`;
}
