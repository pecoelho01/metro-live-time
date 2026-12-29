"use client";

import { useState, useSyncExternalStore } from "react";
import { ElevatorStatisticsCard } from "@/app/(metro)/[network]/mapa/ui/ElevatorStatisticsCard";
import type { NetworkConfig } from "@/app/lib/metro/types";

// Estreito ou baixo: nesses ecrãs, o resumo aberto tapava o mapa.
const COMPACT_SCREEN_QUERY = "(max-width: 760px), (max-height: 500px)";

function subscribeToScreenSize(listener: () => void) {
  const query = window.matchMedia(COMPACT_SCREEN_QUERY);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}

function isCompactScreen() {
  return window.matchMedia(COMPACT_SCREEN_QUERY).matches;
}

/** O resumo começa aberto num ecrã grande e fechado num pequeno, até a pessoa escolher. */
export function useMapSummary() {
  const isCompact = useSyncExternalStore(subscribeToScreenSize, isCompactScreen, () => false);
  const [choice, setChoice] = useState<boolean | null>(null);

  return { isCompact, isOpen: choice ?? !isCompact, setOpen: setChoice };
}

export function MapSummary({ network, trainCount, loading, error, updatedAt, isOpen, onToggle }: {
  network: NetworkConfig;
  trainCount: number;
  loading: boolean;
  error: boolean;
  updatedAt: Date | null;
  isOpen: boolean;
  onToggle: () => void;
}) {
  return (
    <section className="map-summary" aria-label="Resumo operacional">
      <button type="button" className="map-summary__toggle" aria-expanded={isOpen} onClick={onToggle}>
        <span className="map-live-dot" aria-hidden="true" />
        <span className="map-live-metric">
          <strong>{loading ? "–" : trainCount}</strong>
          <span>comboios</span>
        </span>
        <span className="map-summary__chevron" aria-hidden="true">{isOpen ? "▴" : "▾"}</span>
      </button>
      <div className="map-summary__content" hidden={!isOpen}>
        <p className="map-summary__meta">{mapUpdateLabel(error, updatedAt)}</p>
        <ElevatorStatisticsCard />
        <article className="map-dashboard-card">
          <span className="map-dashboard-card__label">Frequência esperada</span>
          <div className="map-frequency-grid">
            {network.statusLines.map((line) => (
              <span className="map-frequency-pill" key={line}>
                <span className={`network-map__filter-dot ${network.lineClass[line] || ""}`} />
                <small>{line}</small>
                <strong>{network.lineHeadwayMinutes[line]} m</strong>
              </span>
            ))}
          </div>
        </article>
      </div>
    </section>
  );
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
