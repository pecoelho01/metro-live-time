"use client";

import { useEffect, useState } from "react";
import {
  parseElevatorStatistics,
  type ElevatorStatistics,
} from "@/app/(metro)/[network]/mapa/lib/elevator-statistics";

export function ElevatorStatisticsCard() {
  const [statistics, setStatistics] = useState<ElevatorStatistics | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();

    async function loadElevatorStatistics() {
      try {
        const response = await fetch("/api/elevators", { signal: controller.signal });
        if (!response.ok) {
          throw new Error("Elevadores indisponíveis");
        }

        const payload: unknown = await response.json();
        setStatistics(parseElevatorStatistics(payload));
      } catch (error) {
        if (!(error instanceof DOMException && error.name === "AbortError")) {
          setFailed(true);
        }
      }
    }

    void loadElevatorStatistics();
    return () => controller.abort();
  }, []);

  const operational = statistics?.operational ?? "–";
  const total = statistics?.total ?? "–";
  const percentage = statistics ? `${statistics.percentage}%` : "–%";
  const metricState = statistics
    ? statistics.operational === statistics.total
      ? "operational"
      : "disrupted"
    : "unavailable";

  return (
    <article className="map-dashboard-card map-dashboard-card--elevators">
      <div className="map-dashboard-card__top">
        <span className="map-dashboard-card__label">
          Elevadores operacionais
        </span>
        <span className="map-dashboard-card__context">Rede</span>
      </div>
      <div className={`map-elevator-metric ${metricState}`}>
        <strong>{operational}/{total}</strong>
        <span>{percentage}</span>
      </div>
      <span className="map-dashboard-card__meta" role={failed ? "status" : undefined}>
        {failed ? "Estado indisponível" : "Estado atual dos equipamentos"}
      </span>
    </article>
  );
}
