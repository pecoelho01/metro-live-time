"use client";

import type { ReactNode } from "react";
import { isMetroClosed } from "@/app/(metro)/[network]/lib/departures";
import {
  buildRenderedSegments,
  calculateDurationMinutes,
  formatDistance,
  formatTime,
  formatWait,
  getAccessGuide,
  transitMapsUrl,
  walkingMapsUrl,
  type RenderedSegment,
} from "@/app/(metro)/[network]/viagem/lib/journey-presentation";
import type { JourneyResult } from "@/app/(metro)/[network]/viagem/lib/types";
import { useSegmentLiveWaits } from "@/app/(metro)/[network]/viagem/hooks/useSegmentLiveWaits";
import type { NetworkConfig } from "@/app/lib/metro/types";

export function JourneyResults({ result, network }: {
  result: JourneyResult;
  network: NetworkConfig;
}) {
  const { waitsBySegment, isClosed } = useSegmentLiveWaits(result, network);

  if (result.fullTransitOnly) {
    return <FullTransitResult result={result} network={network} />;
  }

  const journeyStart = new Date();
  const renderedSegments = buildRenderedSegments(result.segments, waitsBySegment, network, journeyStart);
  const finalArrival = renderedSegments.at(-1)?.arrival ?? journeyStart;
  const durationMinutes = calculateDurationMinutes(
    journeyStart,
    finalArrival,
    result.walkingDistance,
  );
  const stationCount = result.segments.reduce(
    (total, segment) => total + segment.codes.length - 1,
    0,
  );
  // Com o metro encerrado, o aviso é o do primeiro troço, mesmo que o horário preveja comboios.
  const blockedIndex = isClosed ? 0 : renderedSegments.findIndex((segment) => !segment.hasTrain);
  const blockedSegment = renderedSegments[blockedIndex];
  const isStartClosed = blockedSegment
    ? isClosed || isMetroClosed(blockedSegment.start, network, journeyStart)
    : false;
  const noService = blockedSegment ? describeNoService(blockedSegment, blockedIndex > 0, isStartClosed) : null;

  return (
    <section className="results visible journey-results">
      <JourneySummary
        result={result}
        durationMinutes={durationMinutes}
        stationCount={stationCount}
        unavailableLabel={noService?.label}
      />

      {noService ? (
        <div className="journey-timeline">
          <NoServiceResult title={noService.title} detail={noService.detail} />
        </div>
      ) : (
        <JourneyTimeline result={result} renderedSegments={renderedSegments} network={network} />
      )}

      <JourneyAccess result={result} network={network} />
    </section>
  );
}

function JourneyTimeline({ result, renderedSegments, network }: {
  result: JourneyResult;
  renderedSegments: RenderedSegment[];
  network: NetworkConfig;
}) {
  return (
    <div className="journey-timeline">
      {renderedSegments.length === 0 && !result.transportInterface ? <WalkOnlyResult result={result} /> : null}
      {renderedSegments.map((segment, index) => (
        <JourneyLeg
          key={`${segment.segment.line}-${segment.start.code}-${segment.end.code}`}
          renderedSegment={segment}
          index={index}
          isLast={index === renderedSegments.length - 1}
          network={network}
        />
      ))}
      {result.transportInterface ? (
        <TransitConnection result={result} connection={result.transportInterface.connection} network={network} />
      ) : null}
    </div>
  );
}

function JourneySummary({ result, durationMinutes, stationCount, unavailableLabel }: {
  result: JourneyResult;
  durationMinutes: number;
  stationCount: number;
  unavailableLabel?: string;
}) {
  return (
    <div className="journey-summary">
      <div>
        <p className="eyebrow">Planeador de viagem</p>
        <h2>
          {result.origin.name} <span>→</span> {result.place.label}
        </h2>
      </div>
      <SummaryMeta
        result={result}
        durationMinutes={durationMinutes}
        stationCount={stationCount}
        unavailableLabel={unavailableLabel}
      />
    </div>
  );
}

function SummaryMeta({ result, durationMinutes, stationCount, unavailableLabel }: {
  result: JourneyResult;
  durationMinutes: number;
  stationCount: number;
  unavailableLabel?: string;
}) {
  const transferCount = Math.max(0, result.segments.length - 1);

  if (result.transportInterface && result.segments.length === 0) {
    return (
      <div className="journey-summary__meta">
        <strong>Sem troço de metro</strong>
        <span>A ligação parte de {result.destination.name}</span>
      </div>
    );
  }

  return (
    <div className="journey-summary__meta">
      <strong>{unavailableLabel ?? `${durationMinutes} m${result.transportInterface ? " de metro" : ""}`}</strong>
      <span>
        {stationCount} {stationCount === 1 ? "estação" : "estações"}
        {" · "}
        {transferCount} transbordos{unavailableLabel ? "" : " · tempos estimados"}
      </span>
      {result.transportInterface && !unavailableLabel ? <span>Não inclui a ligação seguinte</span> : null}
    </div>
  );
}

function JourneyLeg({ renderedSegment, index, isLast, network }: {
  renderedSegment: RenderedSegment;
  index: number;
  isLast: boolean;
  network: NetworkConfig;
}) {
  const {
    segment,
    departure,
    arrival,
    start,
    end,
    direction,
    liveWaits,
    waits,
  } = renderedSegment;
  const lineClass = network.lineClass[segment.line] || "";

  return (
    <article className="journey-leg">
      <div className="journey-node">
        <time>{formatTime(departure)}</time>
        <span className={`journey-node__marker ${lineClass}`} />
        <div>
          <strong>{start.name}</strong>
          <span>
            {index === 0
              ? "Partida"
              : `Transbordo para a linha ${segment.line}`}
          </span>
          <UpcomingTrains
            waits={waits}
            usingLiveData={liveWaits.length > 0}
          />
        </div>
      </div>

      <div className={`journey-ride line-${lineClass || "default"}`}>
        <span className={`selected-line ${lineClass}`} />
        <strong>
          Linha {segment.line}, sentido {direction?.name || "terminal"}
        </strong>
        <span>{segment.codes.length - 1} estações</span>
      </div>

      <div className="journey-node">
        <time>{formatTime(arrival)}</time>
        <span className={`journey-node__marker ${lineClass}`} />
        <div>
          <strong>{end.name}</strong>
          <span>{isLast ? "Chegada" : "Transbordo"}</span>
        </div>
      </div>
    </article>
  );
}

function UpcomingTrains({ waits, usingLiveData }: { waits: number[]; usingLiveData: boolean }) {
  return (
    <div
      className={`journey-upcoming-trains ${usingLiveData ? "live" : "estimated"}`}
    >
      <span>Próximos metros</span>
      <div>
        {waits.map((seconds, index) => (
          <strong key={`${seconds}-${index}`}>
            {formatWait(seconds)}
          </strong>
        ))}
      </div>
      <small>
        {usingLiveData
          ? "Tempo real"
          : "Estimativa por horário/intervalo"}
      </small>
    </div>
  );
}

/** O aviso só afirma o que se sabe da linha escolhida: outra linha pode ainda fazer o percurso. */
function describeNoService(blockedSegment: RenderedSegment, isTransfer: boolean, isStartClosed: boolean) {
  const { start, segment, direction } = blockedSegment;
  const lineDirection = `linha ${segment.line}, sentido ${direction?.name || "terminal"}`;

  if (isTransfer) {
    return {
      label: "Sem comboios",
      title: `Já não há ligação pela linha ${segment.line}`,
      detail: `Quando chegares a ${start.name}, não há comboios da ${lineDirection}.`,
    };
  }
  if (isStartClosed) {
    return {
      label: "Metro fechado",
      title: "O metro está fechado",
      detail: `A esta hora não há comboios da ${lineDirection}, em ${start.name}.`,
    };
  }
  return {
    label: "Sem comboios",
    title: `Já não há comboios da linha ${segment.line} neste sentido`,
    detail: `A esta hora, a ${lineDirection}, já não passa em ${start.name}.`,
  };
}

function NoServiceResult({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="journey-walk-only" role="status">
      <strong>{title}</strong>
      <span>{detail}</span>
    </div>
  );
}

function WalkOnlyResult({ result }: { result: JourneyResult }) {
  return (
    <div className="journey-walk-only">
      <strong>
        Já estás na estação mais conveniente: {result.origin.name}
      </strong>
      <span>
        Cerca de {formatDistance(result.walkingDistance)} a pé até ao destino
      </span>
    </div>
  );
}

function JourneyAccess({ result, network }: { result: JourneyResult; network: NetworkConfig }) {
  const hasMetroSegments = result.segments.length > 0;

  return (
    <div className="journey-access">
      <h3>Acessos recomendados</h3>
      <div className={`journey-access__grid${hasMetroSegments ? "" : " single"}`}>
        {hasMetroSegments ? (
          <article>
            <span>Entrada · {result.origin.name}</span>
            <strong>
              {getAccessGuide(network, result.origin, "entrance")}
            </strong>
          </article>
        ) : null}
        <article>
          <span>Saída · {result.destination.name}</span>
          <strong>
            {getAccessGuide(
              network,
              result.destination,
              "exit",
              result.place.label,
              result.recommendedExit,
            )}
          </strong>
          {result.transportInterface ? (
            <p>Segue para: {result.transportInterface.connection}.</p>
          ) : (
            <WalkingDirections result={result} />
          )}
        </article>
      </div>
    </div>
  );
}

function WalkingDirections({ result }: { result: JourneyResult }) {
  return (
    <>
      <p>
        Cerca de {formatDistance(result.walkingDistance)} a pé até ao destino
      </p>
      <a href={walkingMapsUrl(result)} target="_blank" rel="noreferrer">
        Ver percurso pedonal no mapa
      </a>
    </>
  );
}

function TransitConnection({ result, connection, network }: {
  result: JourneyResult;
  connection: string;
  network: NetworkConfig;
}) {
  return (
    <TransitCard
      title="Continuar em transportes públicos"
      href={transitMapsUrl(result.destination, result.place, network)}
      linkLabel="Ver ligação no Google Maps"
    >
      A partir de {result.destination.name}, segue para: {connection}.
    </TransitCard>
  );
}

function TransitCard({ title, href, linkLabel, children }: {
  title: string;
  href: string;
  linkLabel: string;
  children: ReactNode;
}) {
  return (
    <article className="journey-transit-card">
      <span className="journey-transit-card__icon" aria-hidden="true">
        ↗
      </span>
      <div>
        <strong>{title}</strong>
        <p>{children}</p>
        <a href={href} target="_blank" rel="noreferrer">
          {linkLabel}
        </a>
      </div>
    </article>
  );
}

function FullTransitResult({ result, network }: { result: JourneyResult; network: NetworkConfig }) {
  return (
    <section className="results visible journey-results">
      <div className="journey-summary">
        <div>
          <p className="eyebrow">Planeador de viagem</p>
          <h2>
            {result.origin.name} <span>→</span> {result.place.label}
          </h2>
        </div>
        <div className="journey-summary__meta">
          <strong>Consultar o percurso completo</strong>
          <span>Sem interface recomendada automaticamente</span>
        </div>
      </div>
      <div className="journey-timeline">
        <TransitCard
          title="Consultar o percurso completo"
          href={transitMapsUrl(result.origin, result.place, network)}
          linkLabel="Ver percurso completo no Google Maps"
        >
          Não existe uma ligação intermédia suficientemente segura para este destino.
        </TransitCard>
      </div>
    </section>
  );
}
