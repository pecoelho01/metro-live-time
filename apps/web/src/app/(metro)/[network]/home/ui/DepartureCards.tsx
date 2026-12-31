import type { Route } from "next";
import Link from "next/link";
import { WaitingMessage, WaitingTrack } from "@/app/(metro)/[network]/home/ui/WaitingTrain";
import {
  expectedDepartureGroupCount,
  formatWait,
  liveMapTrainId,
  waitColorClass,
  type Departure,
  type DepartureGroup,
} from "@/app/(metro)/[network]/lib/departures";
import type { NetworkConfig, Station } from "@/app/lib/metro/types";

const trainLabels = ["1.º comboio", "2.º comboio", "3.º comboio"];

export function DepartureCards({ groups, station, network, isFirstLoad, isClosed }: {
  groups: DepartureGroup[];
  station: Station;
  network: NetworkConfig;
  isFirstLoad: boolean;
  isClosed: boolean;
}) {
  // Antes da espera: com o metro encerrado não há tempos por que esperar.
  if (isClosed) {
    return (
      <div className="trains empty">
        <p>Metro encerrado.</p>
      </div>
    );
  }

  // Só na primeira carga: numa atualização sem partidas, fica a mensagem.
  if (isFirstLoad && groups.length === 0) {
    const cardCount = expectedDepartureGroupCount(station, network);
    // A chave reinicia o texto da espera quando muda a estação.
    return network.dataMode === "live"
      ? <WaitingDepartureCards key={station.code} cardCount={cardCount} station={station} network={network} />
      : <DepartureCardsSkeleton cardCount={cardCount} />;
  }

  if (groups.length === 0) {
    return (
      <div className="trains empty">
        <p>Sem tempos disponíveis para esta estação neste momento.</p>
      </div>
    );
  }

  return (
    <div className="trains">
      {groups.map((group) => (
        <DepartureDirection
          key={`${group.line}-${group.destination}`}
          group={group}
          station={station}
          network={network}
        />
      ))}
    </div>
  );
}

/** O comboio no lugar do primeiro cartão cinzento; os restantes mantêm-se. */
function WaitingDepartureCards({ cardCount, station, network }: {
  cardCount: number;
  station: Station;
  network: NetworkConfig;
}) {
  return (
    <div className="trains departure-cards-skeleton" role="status">
      <div className="waiting-card">
        <SkeletonCard />
        <div className="waiting-scene">
          <p className="waiting-message"><WaitingMessage /></p>
          <WaitingTrack lineClasses={station.lines.map((line) => network.lineClass[line] || "")} />
        </div>
      </div>
      {Array.from({ length: cardCount - 1 }, (_, cardIndex) => <SkeletonCard key={cardIndex} />)}
    </div>
  );
}

function DepartureCardsSkeleton({ cardCount }: { cardCount: number }) {
  return (
    <div
      className="trains departure-cards-skeleton"
      role="status"
      aria-label="A consultar os próximos metros"
    >
      {Array.from({ length: cardCount }, (_, cardIndex) => <SkeletonCard key={cardIndex} />)}
    </div>
  );
}

function SkeletonCard() {
  return (
    <article className="direction departure-card-skeleton" aria-hidden="true">
      <div className="direction-header">
        <span className="skeleton-block skeleton-block--direction" />
        <span className="skeleton-block skeleton-block--badge" />
      </div>
      <div className="train-times">
        {trainLabels.map((label) => (
          <div className="train-time" key={label}>
            <span className="skeleton-block skeleton-block--label" />
            <span className="skeleton-block skeleton-block--time" />
          </div>
        ))}
      </div>
    </article>
  );
}

function DepartureDirection({ group, station, network }: {
  group: DepartureGroup;
  station: Station;
  network: NetworkConfig;
}) {
  const lineClass = network.lineClass[group.line] || "default";
  const visibleTrains = group.trains.slice(0, 3);

  return (
    <article className={`direction ${group.source} line-${lineClass}`}>
      <div className="direction-header">
        <strong
          className="direction-title"
          aria-label={`${group.line} sentido ${group.destination}`}
        >
          <span>Sentido - {group.destination}</span>
        </strong>
        <span className={`source-badge ${group.source}`}>
          {group.source === "estimated" ? "Estimado" : "Tempo real"}
        </span>
      </div>

      <div className={`train-times train-times--${visibleTrains.length}`}>
        {visibleTrains.map((train, index) => (
          <DepartureTime
            key={`${train.vehicleId}-${train.destination}-${index}`}
            train={train}
            index={index}
            station={station}
            network={network}
          />
        ))}
      </div>

      {group.source === "estimated" ? (
        <p className="train-meta">Estimativa por horário/intervalo</p>
      ) : null}
    </article>
  );
}

function DepartureTime({ train, index, station, network }: {
  train: Departure;
  index: number;
  station: Station;
  network: NetworkConfig;
}) {
  const followId = index === 0 && train.source === "live"
    ? liveMapTrainId(train, station, network)
    : "";

  return (
    <div className="train-time">
      <strong className="train-label">
        {trainLabels[index] || `Previsão ${index + 1}`}
      </strong>
      <div className={`time ${waitColorClass(train)}`}>
        {formatWait(train)}
      </div>
      {followId ? (
        <Link
          className="follow-train-button"
          href={trainMapUrl(followId, station, network)}
        >
          <span>Seguir comboio</span>
        </Link>
      ) : null}
    </div>
  );
}

function trainMapUrl(followId: string, station: Station, network: NetworkConfig): Route {
  const searchParams = new URLSearchParams({ comboio: followId, estacao: station.code });

  return `/${network.slug}/mapa?${searchParams}` as Route;
}
