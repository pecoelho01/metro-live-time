"use client";

import { useState, useSyncExternalStore } from "react";
import { liveUpdateLabel, type LiveDataStatus } from "@/app/(metro)/[network]/mapa/lib/live-data-status";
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

export function MapSummary({ network, trainCount, selectedLine, status, updatedAt, isOpen, onToggle }: {
  network: NetworkConfig;
  /** Comboios da linha escolhida, ou da rede toda. */
  trainCount: number;
  selectedLine: string;
  status: LiveDataStatus;
  updatedAt: Date | null;
  isOpen: boolean;
  onToggle: () => void;
}) {
  const hasNoData = status === "loading" || status === "unavailable" || status === "expired";

  return (
    <section className="map-summary" aria-label="Resumo operacional">
      <button type="button" className="map-summary__toggle" aria-expanded={isOpen} onClick={onToggle}>
        <span className={`map-live-dot${status === "live" ? "" : " map-live-dot--off"}`} aria-hidden="true" />
        <span className="map-live-metric">
          <strong>{hasNoData ? "–" : trainCount}</strong>
          <span>{selectedLine === "all" ? "comboios" : `comboios na ${selectedLine}`}</span>
        </span>
        <span className="map-summary__chevron" aria-hidden="true">{isOpen ? "▴" : "▾"}</span>
      </button>
      <div className="map-summary__content" hidden={!isOpen}>
        <p className="map-summary__meta">{liveUpdateLabel(status, updatedAt)}</p>
        <ElevatorStatisticsCard />
        <article className="map-dashboard-card">
          <span className="map-dashboard-card__label">Frequência esperada</span>
          <div className="map-frequency-grid">
            {network.statusLines.map((line) => (
              <span className="map-frequency-pill" key={line}>
                <span className={`network-map__filter-dot ${network.lineClass[line] || ""}`} />
                <small>{line}</small>
                <strong>{network.lineHeadwayMinutes[line]} min</strong>
              </span>
            ))}
          </div>
        </article>
      </div>
    </section>
  );
}
