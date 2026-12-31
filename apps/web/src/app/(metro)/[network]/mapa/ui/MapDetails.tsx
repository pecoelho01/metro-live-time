import type { Route } from "next";
import Link from "next/link";
import { useMemo, type MouseEvent, type ReactNode } from "react";
import { formatWait } from "@/app/(metro)/[network]/lib/departures";
import type { useLiveNetworkMap } from "@/app/(metro)/[network]/mapa/hooks/useLiveNetworkMap";
import { liveTimesNotice, type LiveDataStatus } from "@/app/(metro)/[network]/mapa/lib/live-data-status";
import type { LiveTrain } from "@/app/(metro)/[network]/mapa/lib/live-map";
import {
  stationTimes,
  type StationDirectionTimes,
  type StationTimes,
} from "@/app/(metro)/[network]/mapa/lib/station-times";
import { trainStops, type TrainStop, type TrainStops } from "@/app/(metro)/[network]/mapa/lib/train-stops";
import { stationSlug } from "@/app/lib/metro/routing";
import type { NetworkConfig, Station } from "@/app/lib/metro/types";

export function unavailableTrainMessage(station: Station | null): string {
  const message = "Este comboio já não está disponível.";
  return station ? `${message} Estes são os próximos tempos em ${station.name}.` : message;
}

/** Escolhe o cartão a mostrar sobre o mapa. */
export function MapDetailsPanel({ network, liveMap, status, onClose }: {
  network: NetworkConfig;
  liveMap: ReturnType<typeof useLiveNetworkMap>;
  status: LiveDataStatus;
  onClose: () => void;
}) {
  const { selectedTrain, selectedStation, isTrainUnavailable, updatedAt, now } = liveMap;
  const times = useStationTimes(network, liveMap);
  const liveNotice = liveTimesNotice(status, updatedAt, times);

  if (selectedTrain) {
    return <TrainDetails train={selectedTrain} network={network} now={now} liveNotice={liveNotice} onClose={onClose} />;
  }
  if (selectedStation && times) {
    return (
      <StationDetails
        station={selectedStation}
        network={network}
        times={status === "loading" ? null : times}
        liveNotice={liveNotice}
        onDismissNotice={isTrainUnavailable ? liveMap.dismissNotice : null}
        onClose={onClose}
      />
    );
  }
  return isTrainUnavailable ? <UnavailableTrainDetails onClose={onClose} /> : null;
}

/** Só com a estação aberta, e uma vez por segundo em vez de a cada passo da animação. */
function useStationTimes(network: NetworkConfig, liveMap: ReturnType<typeof useLiveNetworkMap>) {
  const { selectedStation, waitingPayload, updatedAt, now } = liveMap;
  const second = Math.floor(now / 1_000);
  const fetchedAt = updatedAt?.getTime() ?? 0;

  return useMemo(
    () => selectedStation && stationTimes(waitingPayload, selectedStation, network, { fetchedAt, now: second * 1_000 }),
    [selectedStation, waitingPayload, network, fetchedAt, second],
  );
}

export function TrainDetails({ train, network, now, liveNotice, onClose }: {
  train: LiveTrain;
  network: NetworkConfig;
  now: number;
  liveNotice: string | null;
  onClose: () => void;
}) {
  const journey = trainStops(train, now);

  return (
    <aside className="map-details" aria-label="Detalhes do metro">
      <MapDetailsHeader title={train.direction} lineClass={network.lineClass[train.line]} onClose={onClose}>
        <span className="map-details__line">{train.line}, sentido</span>
      </MapDetailsHeader>
      {/* Focável para o teclado poder deslocar o cartão num ecrã baixo. */}
      <div className="map-details__body" role="group" aria-label="Percurso do comboio" tabIndex={0}>
        {liveNotice ? <p className="map-details__message">{liveNotice}</p> : null}
        <div role="status">
          {train.missingSince !== null ? <p className="map-details__message">Sem dados recentes deste comboio.</p> : null}
        </div>
        {journey ? <TrainJourney journey={journey} network={network} /> : (
          <p className="map-details__state">Em movimento</p>
        )}
      </div>
    </aside>
  );
}

function TrainJourney({ journey, network }: { journey: TrainStops; network: NetworkConfig }) {
  const [nextStop, ...followingStops] = journey.stops;
  const areAllEstimated = journey.stops.every((stop) => stop.isEstimated);

  return (
    <>
      <p className="map-details__state">{trainStateText(journey, network)}</p>
      {nextStop ? (
        <p className="map-details__next">
          <span>Próxima: <strong>{stationName(network, nextStop.stationCode)}</strong></span>
          <StopTime stop={nextStop} showLabel={!areAllEstimated} />
        </p>
      ) : null}
      {followingStops.length > 0 ? (
        <ul className="map-details__stops" aria-label="Paragens seguintes">
          {followingStops.map((stop) => (
            <li key={stop.stationCode}>
              <span>{stationName(network, stop.stationCode)}</span>
              <StopTime stop={stop} showLabel={!areAllEstimated} />
            </li>
          ))}
        </ul>
      ) : null}
      {nextStop && areAllEstimated ? <p className="map-details__estimated">Estimado</p> : null}
    </>
  );
}

function StopTime({ stop, showLabel }: { stop: TrainStop; showLabel: boolean }) {
  return (
    <span className="map-details__time">
      {stop.isEstimated
        ? `cerca de ${Math.max(1, Math.round(stop.seconds / 60))} min`
        : formatWait({ seconds: stop.seconds, minutes: null, time: null })}
      {stop.isEstimated && showLabel ? <span className="map-details__estimated">Estimado</span> : null}
    </span>
  );
}

function trainStateText({ state, currentStationCode, departureSeconds }: TrainStops, network: NetworkConfig): string {
  const name = currentStationCode ? stationName(network, currentStationCode) : "";

  switch (state) {
    case "moving":
      return "Em movimento";
    case "at-station":
      return `Na estação ${name}`;
    case "at-origin": {
      const terminal = `No terminal ${name}`;
      if (departureSeconds === null) return terminal;
      return `${terminal} · Partida em ${formatWait({ seconds: departureSeconds, minutes: null, time: null })}`;
    }
    case "finished":
      return `No terminal ${name} · Fim da viagem`;
    default: {
      const exhaustiveCheck: never = state;
      return exhaustiveCheck;
    }
  }
}

function stationName(network: NetworkConfig, stationCode: string): string {
  return network.stations.find((station) => station.code === stationCode)?.name ?? stationCode;
}

export function StationDetails({ station, network, times, liveNotice, onDismissNotice, onClose }: {
  station: Station;
  network: NetworkConfig;
  /** `null` enquanto os tempos não chegam. */
  times: StationTimes | null;
  liveNotice: string | null;
  /** Presente quando o cartão abriu no lugar de um comboio que já não existe. */
  onDismissNotice: (() => void) | null;
  onClose: () => void;
}) {
  const stationUrl = (`/${network.slug}/estacoes/${stationSlug(station, network)}`) as Route;
  const message = stationMessage(times);

  return (
    <aside className="map-details" aria-label={`Estação ${station.name}`}>
      <MapDetailsHeader title={station.name} onClose={onClose} />
      <div className="map-details__body">
        {onDismissNotice ? <UnavailableNotice onDismiss={onDismissNotice} /> : null}
        {liveNotice && !times?.isClosed ? <p className="map-details__message">{liveNotice}</p> : null}
        <ul className="map-details__lines" aria-label="Linhas">
          {station.lines.map((line) => (
            <li key={line}>
              <span className="map-details__line-name">
                <span className={`network-map__filter-dot ${network.lineClass[line] || ""}`} />
                {line}
              </span>
              {times && !times.isClosed
                ? <DirectionTimes directions={times.lines.find((candidate) => candidate.line === line)?.directions ?? []} />
                : null}
            </li>
          ))}
        </ul>
        {message ? <p className="map-details__message">{message}</p> : null}
        <Link className="map-details__action" href={stationUrl}>
          Ver tempos de espera
        </Link>
      </div>
    </aside>
  );
}

function stationMessage(times: StationTimes | null): string | null {
  if (!times) {
    return "A consultar os próximos metros…";
  }
  if (times.isClosed) {
    return "Metro encerrado.";
  }
  return times.lines.every((line) => line.directions.length === 0)
    ? "Sem tempos disponíveis para esta estação neste momento."
    : null;
}

function DirectionTimes({ directions }: { directions: StationDirectionTimes[] }) {
  return (
    <ul className="map-details__directions">
      {directions.map(({ directionKey, destination, source, departures: [next, following] }) => (
        <li key={directionKey}>
          <span className="map-details__destination">
            {destination}
            {source === "estimated" ? <span className="map-details__estimated">Estimado</span> : null}
          </span>
          <span className="map-details__departures">
            <strong>{formatWait(next)}</strong>
            {following ? <span><span className="map-details__after">depois </span>{formatWait(following)}</span> : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

function UnavailableNotice({ onDismiss }: { onDismiss: () => void }) {
  function dismiss(event: MouseEvent<HTMLButtonElement>) {
    // O botão desaparece com o aviso: o foco fica no cartão.
    event.currentTarget.closest(".map-details")?.querySelector<HTMLButtonElement>(".map-details__close")?.focus();
    onDismiss();
  }

  return (
    <div className="map-details__notice">
      <p>{unavailableTrainMessage(null)}</p>
      <button type="button" aria-label="Dispensar aviso" onClick={dismiss}>×</button>
    </div>
  );
}

function UnavailableTrainDetails({ onClose }: { onClose: () => void }) {
  return (
    <aside className="map-details" aria-label="Comboio indisponível">
      <MapDetailsHeader title="Comboio indisponível" onClose={onClose} />
      <div className="map-details__notice">
        <p>{unavailableTrainMessage(null)}</p>
      </div>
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
