"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { startVisiblePolling } from "@/app/(metro)/[network]/lib/visible-polling";
import { liveTrainsFromPayload, type LiveTrain } from "@/app/(metro)/[network]/mapa/lib/live-map";
import type { NetworkConfig, Station } from "@/app/lib/metro/types";

const LIVE_REFRESH_INTERVAL_MS = 10_000;
// Atualiza o relógio várias vezes por segundo para animar a posição estimada dos comboios.
const ANIMATION_CLOCK_INTERVAL_MS = 250;

export function useLiveNetworkMap(
  network: NetworkConfig,
  followedTrainId: string,
  preferredStationCode: string,
) {
  const supportsLiveMap = network.id === "lisbon";
  const [lineFilter, setLineFilter] = useState("all");
  const [trains, setTrains] = useState<LiveTrain[]>([]);
  const [loading, setLoading] = useState(supportsLiveMap);
  const [error, setError] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [selectedTrain, setSelectedTrain] = useState<LiveTrain | null>(null);
  const [selectedStation, setSelectedStation] = useState<Station | null>(null);
  // O comboio do endereço só é selecionado até o utilizador fazer a primeira escolha no mapa.
  const shouldFollowTrainRef = useRef(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!supportsLiveMap) {
      return;
    }

    const timer = window.setInterval(() => setNow(Date.now()), ANIMATION_CLOCK_INTERVAL_MS);

    return () => window.clearInterval(timer);
  }, [supportsLiveMap]);

  useEffect(() => {
    if (!supportsLiveMap) {
      return;
    }

    let isCancelled = false;
    let lastRequestAt = 0;
    shouldFollowTrainRef.current = true;

    async function refresh() {
      lastRequestAt = Date.now();
      try {
        const payload = await fetchNetworkWaitingTimes();
        if (isCancelled) {
          return;
        }

        const fetchedAt = Date.now();
        const nextTrains = liveTrainsFromPayload(payload, network, {
          fetchedAt,
          followedTrainId,
          preferredStationCode,
        });
        setTrains(nextTrains);
        setSelectedTrain((currentTrain) => (
          currentTrain
            ? nextTrains.find((train) => train.id === currentTrain.id) ?? null
            : null
        ));
        setError(false);
        setUpdatedAt(new Date(fetchedAt));

        const followedTrain = findFollowedTrain(nextTrains, followedTrainId);
        if (followedTrain && shouldFollowTrainRef.current) {
          setSelectedStation(null);
          setSelectedTrain(followedTrain);
          setLineFilter(followedTrain.line);
        }
      } catch {
        if (!isCancelled) {
          setError(true);
        }
      } finally {
        if (!isCancelled) {
          setLoading(false);
        }
      }
    }

    void refresh();
    const stopPolling = startVisiblePolling({
      refresh,
      intervalMs: LIVE_REFRESH_INTERVAL_MS,
      getLastRequestAt: () => lastRequestAt,
    });

    return () => {
      isCancelled = true;
      stopPolling();
    };
  }, [followedTrainId, network, preferredStationCode, supportsLiveMap]);

  // Estáveis, para o mapa 3D não voltar a renderizar com o relógio da animação.
  const selectLine = useCallback((line: string) => {
    shouldFollowTrainRef.current = false;
    setLineFilter(line);
  }, []);

  const selectTrain = useCallback((train: LiveTrain) => {
    shouldFollowTrainRef.current = false;
    setSelectedStation(null);
    setSelectedTrain(train);
  }, []);

  const selectStation = useCallback((station: Station) => {
    shouldFollowTrainRef.current = false;
    setSelectedTrain(null);
    setSelectedStation(station);
  }, []);

  const clearSelection = useCallback(() => {
    shouldFollowTrainRef.current = false;
    setSelectedTrain(null);
    setSelectedStation(null);
  }, []);

  return {
    lineFilter,
    selectLine,
    trains,
    loading,
    error,
    updatedAt,
    now,
    selectedTrain,
    selectedStation,
    selectTrain,
    selectStation,
    clearSelection,
  };
}

async function fetchNetworkWaitingTimes(): Promise<unknown> {
  const response = await fetch("/api/waiting/ALL", { cache: "no-store" });
  const payload: unknown = await response.json();
  if (!response.ok) {
    throw new Error("Tempo real indisponível");
  }
  return payload;
}

function findFollowedTrain(trains: LiveTrain[], followedTrainId: string): LiveTrain | null {
  if (!followedTrainId) {
    return null;
  }

  return trains.find((train) => train.id === followedTrainId) ?? null;
}
