import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { liveTrainProgress, type LiveTrain } from "@/app/(metro)/[network]/mapa/lib/live-map";
import { stationSlug } from "@/app/lib/metro/routing";
import type { NetworkConfig, Station } from "@/app/lib/metro/types";

export function TrainDetails({ train, network, now, onClose }: {
  train: LiveTrain;
  network: NetworkConfig;
  now: number;
  onClose: () => void;
}) {
  const progress = liveTrainProgress(train, now);
  const nextStationCode = progress ? train.route[progress.toIndex] ?? train.route[progress.fromIndex] : null;
  const station = network.stations.find((candidate) => candidate.code === nextStationCode);

  return (
    <aside className="map-details" aria-label="Detalhes do metro">
      <MapDetailsHeader title={train.direction} lineClass={network.lineClass[train.line]} onClose={onClose}>
        <span className="map-details__line">{train.line}, sentido</span>
      </MapDetailsHeader>
      <p className="map-details__state">
        {progress?.stopped ? "Na estação" : "Em movimento"}
        {station ? <> · Próxima: <strong>{station.name}</strong></> : null}
      </p>
      <div role="status">
        {train.missingSince !== null ? <p className="map-details__state">Sem dados recentes deste comboio.</p> : null}
      </div>
    </aside>
  );
}

export function StationDetails({ station, network, onClose }: {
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

function MapDetailsHeader({ title, lineClass, onClose, children }: {
  title: string;
  lineClass?: string;
  onClose: () => void;
  children?: ReactNode;
}) {
  return (
    <div className="map-details__top">
      {lineClass ? <span className={`network-map__filter-dot ${lineClass}`} /> : null}
      <div className="map-details__title">
        {children}
        <strong>{title}</strong>
      </div>
      <button className="map-details__close" type="button" aria-label="Fechar detalhes" onClick={onClose}>
        ×
      </button>
    </div>
  );
}
