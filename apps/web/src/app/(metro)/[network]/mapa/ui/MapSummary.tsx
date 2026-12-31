"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { hasServiceStarted } from "@/app/(metro)/[network]/lib/departures";
import { liveUpdateLabel, type LiveDataStatus } from "@/app/(metro)/[network]/mapa/lib/live-data-status";
import { ElevatorStatisticsCard } from "@/app/(metro)/[network]/mapa/ui/ElevatorStatisticsCard";
import { averageHeadwaySeconds } from "@/app/lib/metro/timetable";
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

const MINUTE_MS = 60_000;

function subscribeToMinute(listener: () => void) {
  const timer = window.setInterval(listener, MINUTE_MS);
  return () => window.clearInterval(timer);
}

function currentMinute() {
  return Math.floor(Date.now() / MINUTE_MS);
}

/**
 * Minutos entre comboios de cada linha, ou `null` sem comboios. Com horário oficial, muda com a hora; só o browser
 * a conhece, por isso o HTML do servidor não mostra valores. O mapa redesenha várias vezes por segundo e o
 * cálculo só se repete a cada minuto.
 */
function useLineFrequencies(network: NetworkConfig, isClosed: boolean): Record<string, number | null> {
  const minute = useSyncExternalStore(subscribeToMinute, currentMinute, () => null);

  return useMemo(() => {
    const now = minute === null ? null : new Date(minute * MINUTE_MS);

    function lineFrequency(line: string) {
      const { timetable } = network;
      if (!timetable) return network.lineHeadwayMinutes[line];
      // Antes da abertura, a hora das 06:00 já teria intervalos das primeiras partidas.
      if (isClosed || !now || !hasServiceStarted(now)) return null;

      const seconds = averageHeadwaySeconds(timetable, line, now);
      return seconds === null ? null : Math.max(1, Math.round(seconds / 60));
    }

    return Object.fromEntries(network.statusLines.map((line) => [line, lineFrequency(line)]));
  }, [network, isClosed, minute]);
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
  const frequencies = useLineFrequencies(network, status === "closed");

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
                <strong>{frequencies[line] === null ? "–" : `${frequencies[line]} min`}</strong>
              </span>
            ))}
          </div>
        </article>
      </div>
    </section>
  );
}
