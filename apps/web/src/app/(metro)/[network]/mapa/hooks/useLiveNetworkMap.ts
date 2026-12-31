"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { startVisiblePolling } from "@/app/(metro)/[network]/lib/visible-polling";
import {
  liveTrainIdFromLink,
  liveTrainsFromPayload,
  type LiveTrain,
} from "@/app/(metro)/[network]/mapa/lib/live-map";
import {
  EMPTY_LIVE_MAP_STATE,
  expireLiveMap,
  updateLiveMap,
  type LiveMapState,
} from "@/app/(metro)/[network]/mapa/lib/live-train-tracking";
import type { NetworkConfig, Station } from "@/app/lib/metro/types";
import { isClosedWaitingPayload, isWaitingPayload } from "@/app/lib/metro/waiting";

const LIVE_REFRESH_INTERVAL_MS = 10_000;
// Atualiza o relógio várias vezes por segundo para animar a posição estimada dos comboios.
const ANIMATION_CLOCK_INTERVAL_MS = 250;
// Acima dos 8 s que o servidor pode demorar e abaixo do intervalo de atualização: um pedido pendurado conta como falha.
const LIVE_REQUEST_TIMEOUT_MS = 9_000;
const LOST_TRAIN_NOTICE_MS = 10_000;

export function useLiveNetworkMap(
  network: NetworkConfig,
  followedTrainId: string,
  preferredStationCode: string,
) {
  const supportsLiveMap = network.id === "lisbon";
  const [lineFilter, setLineFilter] = useState("all");
  const [liveMap, setLiveMap] = useState<LiveMapState>(EMPTY_LIVE_MAP_STATE);
  const [loading, setLoading] = useState(supportsLiveMap);
  const [error, setError] = useState(false);
  const [isClosed, setIsClosed] = useState(false);
  const [selectedStation, setSelectedStation] = useState<Station | null>(null);
  // O comboio do endereço é selecionado uma só vez, e apenas se o utilizador ainda não escolheu nada no mapa.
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
    let activeController: AbortController | null = null;
    const followedId = liveTrainIdFromLink(followedTrainId);
    shouldFollowTrainRef.current = true;

    async function refresh() {
      lastRequestAt = Date.now();
      try {
        activeController = new AbortController();
        const payload = await fetchNetworkWaitingTimes(activeController);
        if (isCancelled) {
          return;
        }

        const fetchedAt = Date.now();
        const isNetworkClosed = isClosedWaitingPayload(payload);
        setIsClosed(isNetworkClosed);
        if (isNetworkClosed) {
          // Os comboios saem logo, sem o tempo de tolerância nem o aviso de comboio perdido.
          setError(false);
          setLiveMap({ ...EMPTY_LIVE_MAP_STATE, updatedAt: new Date(fetchedAt) });
          return;
        }

        const nextTrains = liveTrainsFromPayload(payload, network, {
          fetchedAt,
          followedTrainId: followedId,
          preferredStationCode,
        });
        const canGlide = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        setLiveMap((current) => updateLiveMap(current, nextTrains, { now: fetchedAt, canGlide }));
        setError(false);

        const followedTrain = findFollowedTrain(nextTrains, followedId);
        if (followedTrain && shouldFollowTrainRef.current) {
          shouldFollowTrainRef.current = false;
          setSelectedStation(null);
          setLiveMap((current) => withSelectedTrain(current, followedTrain.id));
          setLineFilter(followedTrain.line);
        }
      } catch {
        if (!isCancelled) {
          const failedAt = Date.now();
          setError(true);
          setLiveMap((current) => expireLiveMap(current, failedAt));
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
      activeController?.abort();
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
    setLiveMap((current) => withSelectedTrain(current, train.id));
  }, []);

  const selectStation = useCallback((station: Station) => {
    shouldFollowTrainRef.current = false;
    setLiveMap((current) => withSelectedTrain(current, null));
    setSelectedStation(station);
  }, []);

  const clearSelection = useCallback(() => {
    shouldFollowTrainRef.current = false;
    setLiveMap((current) => withSelectedTrain(current, null));
    setSelectedStation(null);
  }, []);

  const { trains, updatedAt, selectedTrainId, lostTrainAt } = liveMap;
  const selectedTrain = trains.find((train) => train.id === selectedTrainId) ?? null;
  const hasLostTrain = lostTrainAt !== null && now - lostTrainAt < LOST_TRAIN_NOTICE_MS;

  return {
    lineFilter,
    selectLine,
    trains,
    loading,
    error,
    isClosed,
    updatedAt,
    now,
    selectedTrain,
    hasLostTrain,
    selectedStation,
    selectTrain,
    selectStation,
    clearSelection,
  };
}

/** Uma nova escolha no mapa retira o aviso do comboio que deixou de ter dados. */
function withSelectedTrain(state: LiveMapState, selectedTrainId: string | null): LiveMapState {
  return { ...state, selectedTrainId, lostTrainAt: null };
}

async function fetchNetworkWaitingTimes(controller: AbortController): Promise<unknown> {
  const timeout = window.setTimeout(() => controller.abort(), LIVE_REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch("/api/waiting/ALL", { cache: "no-store", signal: controller.signal });
    const payload: unknown = await response.json();
    // Uma resposta sem lista de tempos é uma falha, e não uma rede sem comboios.
    if (!response.ok || !isWaitingPayload(payload)) {
      throw new Error("Tempo real indisponível");
    }
    return payload;
  } finally {
    window.clearTimeout(timeout);
  }
}

function findFollowedTrain(trains: LiveTrain[], followedTrainId: string): LiveTrain | null {
  if (!followedTrainId) {
    return null;
  }

  return trains.find((train) => train.id === followedTrainId) ?? null;
}
