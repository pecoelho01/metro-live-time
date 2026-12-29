"use client";

import { useEffect, useMemo, useState } from "react";
import { normalizeText, slugify } from "@/app/lib/text";
import { lisbonLimitedAccessibilityStations } from "@/app/lib/metro/lisbon/data";
import type { NetworkConfig, Station } from "@/app/lib/metro/types";

interface ElevatorEquipment {
  number: string;
  location: string;
  operational: boolean;
}

interface ElevatorStationStatus {
  name: string;
  operational: number;
  outOfService: number;
  total: number;
  equipment: ElevatorEquipment[];
}

interface AccessibilityDetails {
  full: boolean;
  route: string;
  boarding: string;
  information: string;
  source: string;
}

export function StationAccessibility({ station, network }: {
  station: Station;
  network: NetworkConfig;
}) {
  const details = useMemo(() => getAccessibilityDetails(station, network), [network, station]);

  return (
    <div className="station-accessibility">
      <AccessibilitySummary details={details} />
      <dl className="accessibility-list">
        <div>
          <dt>Operacionalidade dos elevadores</dt>
          <dd>
            {network.id === "lisbon" ? (
              <ElevatorStatus station={station} />
            ) : ("O operador não disponibiliza o estado dos elevadores em tempo real.")}
          </dd>
        </div>
        <div>
          <dt>Acesso aos cais</dt>
          <dd>{details.route}</dd>
        </div>
        <div>
          <dt>Embarque</dt>
          <dd>{details.boarding}</dd>
        </div>
        <div>
          <dt>Informação</dt>
          <dd>{details.information}</dd>
        </div>
      </dl>
      <p className="accessibility-warning">
        O estado dos equipamentos pode mudar. Confirma elevadores e escadas
        antes da viagem.
      </p>
      <a
        className="accessibility-source"
        href={details.source}
        target="_blank"
        rel="noreferrer"
      >
        Consultar informação oficial
      </a>
    </div>
  );
}

export function StationAccessibilityOverview({ station, network }: {
  station: Station;
  network: NetworkConfig;
}) {
  const details = useMemo(() => getAccessibilityDetails(station, network), [network, station]);
  const title = details.full
    ? "Percurso acessível"
    : "Acesso condicionado";

  return (
    <div className="station-accessibility-overview">
      <div
        className={`accessibility-overview__status${details.full ? "" : " limited"}`}
      >
        <span className="accessibility-status__dot" aria-hidden="true" />
        <strong>{title}</strong>
      </div>
      {network.id === "lisbon" ? (
        <ElevatorStatus station={station} compact />
      ) : (
        <p className="accessibility-overview__operator">
          Estado dos elevadores não disponibilizado em tempo real.
        </p>
      )}
    </div>
  );
}

function AccessibilitySummary({ details }: { details: AccessibilityDetails }) {
  const statusClass = details.full ? "full" : "limited";
  const title = details.full
    ? "Acessibilidade plena"
    : "Acessibilidade condicionada";
  const description = details.full
    ? "Existe um percurso acessível entre a rua e os cais."
    : "Não existe um percurso contínuo sem escadas entre a rua e os cais.";

  return (
    <div className={`accessibility-status ${statusClass}`}>
      <span className="accessibility-status__dot" aria-hidden="true" />
      <div>
        <strong>{title}</strong>
        <p>{description}</p>
      </div>
    </div>
  );
}

function ElevatorStatus({ station, compact = false }: { station: Station; compact?: boolean }) {
  const [status, setStatus] =
    useState<ElevatorStationStatus | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function loadElevatorStatus() {
      try {
        const response = await fetch("/api/elevators");
        const payload = await response.json() as {
          stations?: ElevatorStationStatus[];
        };
        if (!response.ok) {
          throw new Error("Elevadores indisponíveis");
        }

        const stationStatus = payload.stations?.find(
          (item) => stationMatchKey(item.name) === stationMatchKey(station.name),
        ) ?? null;
        if (!cancelled) {
          setStatus(stationStatus);
        }
      } catch {
        if (!cancelled) {
          setFailed(true);
        }
      }
    }

    void loadElevatorStatus();
    return () => {
      cancelled = true;
    };
  }, [station.name]);

  if (failed) {
    return (
      <ElevatorMessage
        state="unavailable"
        message="Não foi possível consultar o estado atual dos elevadores."
      />
    );
  }
  if (status === undefined) {
    return (
      <ElevatorMessage
        state="loading"
        message="A consultar o estado atual…"
      />
    );
  }
  if (status === null) {
    return (
      <ElevatorMessage
        state="unavailable"
        message="Esta estação não tem elevadores."
      />
    );
  }

  return <ElevatorEquipmentList status={status} compact={compact} />;
}

function ElevatorMessage({ state, message }: {
  state: "loading" | "unavailable";
  message: string;
}) {
  const unavailableClass = state === "unavailable" ? " unavailable" : "";

  return (
    <div className={`elevator-operationality${unavailableClass}`}>
      <span className={`elevator-state-dot ${state}`} />
      {message}
    </div>
  );
}

function ElevatorEquipmentList({ status, compact }: {
  status: ElevatorStationStatus;
  compact: boolean;
}) {
  const disrupted = status.outOfService > 0;
  const state = disrupted ? "disrupted" : "operational";

  if (compact) {
    return (
      <div className={`elevator-operationality ${state}`}>
        <div className="elevator-summary">
          <span className={`elevator-state-dot ${state}`} />
          <span>
            <strong>
              {status.operational} de {status.total} elevadores operacionais
            </strong>
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className={`elevator-operationality ${state}`}>
      <div className="elevator-summary">
        <span className={`elevator-state-dot ${state}`} />
        <span>
          <strong>
            {status.operational} de {status.total} elevadores operacionais
          </strong>
          {disrupted ? ` · ${status.outOfService} fora de serviço` : ""}
        </span>
      </div>
      <div className="elevator-equipment">
        <div className="elevator-equipment__heading" aria-hidden="true">
          <span>Equipamento</span>
          <span>Localização</span>
          <span>Estado</span>
        </div>
        {status.equipment.map((equipment) => (
          <ElevatorEquipmentRow
            key={`${equipment.number}-${equipment.location}`}
            equipment={equipment}
          />
        ))}
      </div>
    </div>
  );
}

function ElevatorEquipmentRow({ equipment }: { equipment: ElevatorEquipment }) {
  const state = equipment.operational ? "operational" : "disrupted";

  return (
    <div className="elevator-equipment__row">
      <strong className="elevator-equipment__number">
        <span className="elevator-symbol" aria-hidden="true">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/assets/elevator.svg" alt="" />
        </span>
        Elevador {equipment.number}
      </strong>
      <span className="elevator-equipment__location">
        {equipment.location}
      </span>
      <span className={`elevator-equipment__state ${state}`}>
        <span>
          {equipment.operational ? "Operacional" : "Fora de serviço"}
        </span>
        <span className={`elevator-state-dot ${state}`} />
      </span>
    </div>
  );
}

function getAccessibilityDetails(station: Station, network: NetworkConfig): AccessibilityDetails {
  if (network.id === "porto") {
    return {
      full: true,
      route: "Elevadores nas estações subterrâneas e rampas nas estações de superfície.",
      boarding: "Cais e veículos nivelados, sem degraus no embarque.",
      information: "Informação visual e sonora nos veículos e nas estações.",
      source: "https://www.metrodoporto.pt/pages/316",
    };
  }

  const full = !lisbonLimitedAccessibilityStations.has(station.code);
  return {
    full,
    route: full
      ? "Elevadores ligam a rua, o átrio e os cais."
      : "Acesso feito por escadas e, quando disponível, escadas rolantes.",
    boarding: full
      ? "Rampa de acesso ao comboio disponível com apoio do operador."
      : "Não existe um percurso contínuo sem escadas entre a rua e os cais.",
    information: "Sinalização visual e recursos de orientação na estação.",
    source: `https://www.metrolisboa.pt/viajar/${slugify(station.name)}/`,
  };
}

function stationMatchKey(value: string): string {
  return normalizeText(value).replace(/[^a-z0-9]/g, "");
}
