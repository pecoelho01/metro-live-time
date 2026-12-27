"use client";

import { useEffect, useState } from "react";
import type { NetworkConfig } from "@/app/lib/metro/types";
import { isRecord } from "@/app/lib/records";

export interface InterruptionMetrics {
  last24Hours: number;
  last7Days: number;
  last30Days: number;
}

export interface InterruptionSummary extends InterruptionMetrics {
  lines: Record<string, InterruptionMetrics>;
}

interface InterruptionSummaryState {
  summary: InterruptionSummary | null;
  loading: boolean;
}

export function useInterruptionSummary(network: NetworkConfig): InterruptionSummaryState {
  const [summary, setSummary] = useState<InterruptionSummary | null>(null);
  const [loading, setLoading] = useState(network.id === "lisbon");

  useEffect(() => {
    if (network.id !== "lisbon") {
      // A rede do Porto não disponibiliza este histórico remoto.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setLoading(false);
      return;
    }

    let isCancelled = false;

    async function loadSummary() {
      try {
        const response = await fetch("/api/interruptions");
        const payload: unknown = await response.json();
        if (response.ok && !isCancelled && isInterruptionSummary(payload)) {
          setSummary(payload);
        }
      } catch {
        // O estado atual continua disponível sem o histórico.
      } finally {
        if (!isCancelled) {
          setLoading(false);
        }
      }
    }

    void loadSummary();
    return () => {
      isCancelled = true;
    };
  }, [network.id]);

  return { summary, loading };
}

function isInterruptionMetrics(value: unknown): value is InterruptionMetrics {
  return isRecord(value)
    && typeof value.last24Hours === "number"
    && typeof value.last7Days === "number"
    && typeof value.last30Days === "number";
}

function isInterruptionSummary(value: unknown): value is InterruptionSummary {
  return isRecord(value)
    && isInterruptionMetrics(value)
    && isRecord(value.lines)
    && Object.values(value.lines).every(isInterruptionMetrics);
}
