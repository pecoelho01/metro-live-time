"use client";

import { useCallback, useEffect, useEffectEvent, useReducer, useState } from "react";
import { startVisiblePolling } from "@/app/(metro)/[network]/lib/visible-polling";
import {
  liveTrainIdFromLink,
  liveTrainsFromPayload,
  type LiveTrain,
} from "@/app/(metro)/[network]/mapa/lib/live-map";
import {
  INITIAL_MAP_SELECTION,
  mapSelectionReducer,
  type LinkedTrain,
} from "@/app/(metro)/[network]/mapa/lib/map-selection";
import type { NetworkConfig, Station } from "@/app/lib/metro/types";
import { isWaitingPayload } from "@/app/lib/metro/waiting";

const LIVE_REFRESH_INTERVAL_MS = 10_000;
// Atualiza o relógio várias vezes por segundo para animar a posição estimada dos comboios.
const ANIMATION_CLOCK_INTERVAL_MS = 250;
// Acima dos 8 s que o servidor pode demorar e abaixo do intervalo de atualização: um pedido pendurado conta como falha.
const LIVE_REQUEST_TIMEOUT_MS = 9_000;

export function useLiveNetworkMap(
  network: NetworkConfig,
  followedTrainLink: string,
  preferredStationCode: string,
) {
  const [selection, dispatch] = useReducer(mapSelectionReducer, INITIAL_MAP_SELECTION);
  const receiveTrains = useCallback((trains: LiveTrain[], link: LinkedTrain | null) => {
    dispatch({ type: "response", trains, link });
  }, []);
  const restartLink = useCallback(() => dispatch({ type: "restart-link" }), []);
  const responses = useLiveResponses({ network, followedTrainLink, preferredStationCode, restartLink, receiveTrains });
  const now = useAnimationClock(network.id === "lisbon");

  // Estáveis, para o mapa 3D não voltar a renderizar com o relógio da animação.
  const selectLine = useCallback((line: string) => dispatch({ type: "select-line", frame: { line } }), []);
  const selectTrain = useCallback((train: LiveTrain) => dispatch({ type: "select-train", train }), []);
  const selectStation = useCallback((station: Station) => dispatch({ type: "select-station", station }), []);
  const clearSelection = useCallback(() => dispatch({ type: "clear-selection" }), []);
  const dismissNotice = useCallback(() => dispatch({ type: "dismiss-notice" }), []);

  return {
    lineFilter: selection.lineFilter,
    lineToFrame: selection.lineToFrame,
    trains: selection.trains,
    selectedTrain: selection.selectedTrain,
    selectedStation: selection.selectedStation,
    isTrainUnavailable: selection.isTrainUnavailable,
    ...responses,
    now,
    selectLine,
    selectTrain,
    selectStation,
    clearSelection,
    dismissNotice,
  };
}

function useAnimationClock(isRunning: boolean) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!isRunning) {
      return;
    }

    const timer = window.setInterval(() => setNow(Date.now()), ANIMATION_CLOCK_INTERVAL_MS);

    return () => window.clearInterval(timer);
  }, [isRunning]);

  return now;
}

/** Pede os tempos da rede enquanto a página está visível e guarda a última resposta válida. */
function useLiveResponses({ network, followedTrainLink, preferredStationCode, restartLink, receiveTrains }: {
  network: NetworkConfig;
  followedTrainLink: string;
  preferredStationCode: string;
  restartLink: () => void;
  receiveTrains: (trains: LiveTrain[], link: LinkedTrain | null) => void;
}) {
  const supportsLiveMap = network.id === "lisbon";
  const [lastResponse, setLastResponse] = useState<{ payload: unknown; updatedAt: Date } | null>(null);
  const [loading, setLoading] = useState(supportsLiveMap);
  const [error, setError] = useState(false);

  const acceptPayload = useEffectEvent((payload: unknown, link: LinkedTrain | null) => {
    const fetchedAt = Date.now();
    const trains = liveTrainsFromPayload(payload, network, { fetchedAt });
    receiveTrains(trains, link);
    setLastResponse({ payload, updatedAt: new Date(fetchedAt) });
    setError(false);
  });

  useEffect(() => {
    if (!supportsLiveMap) {
      return;
    }

    const link = linkedTrain(network, followedTrainLink, preferredStationCode);
    restartLink();

    return startNetworkPolling({
      onPayload: (payload) => acceptPayload(payload, link),
      onFailure: () => setError(true),
      onSettled: () => setLoading(false),
    });
  }, [followedTrainLink, network, preferredStationCode, restartLink, supportsLiveMap]);

  return {
    waitingPayload: lastResponse?.payload ?? null,
    updatedAt: lastResponse?.updatedAt ?? null,
    loading,
    error,
  };
}

/** Pede já os tempos da rede e repete; devolve a função que para e ignora os pedidos em curso. */
function startNetworkPolling({ onPayload, onFailure, onSettled }: {
  onPayload: (payload: unknown) => void;
  onFailure: () => void;
  onSettled: () => void;
}) {
  let isCancelled = false;
  let lastRequestAt = 0;
  let activeController: AbortController | null = null;

  async function refresh() {
    lastRequestAt = Date.now();
    try {
      activeController = new AbortController();
      const payload = await fetchNetworkWaitingTimes(activeController);
      if (!isCancelled) {
        onPayload(payload);
      }
    } catch {
      if (!isCancelled) {
        onFailure();
      }
    } finally {
      if (!isCancelled) {
        onSettled();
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
}

function linkedTrain(network: NetworkConfig, followedTrainLink: string, stationCode: string): LinkedTrain | null {
  if (!followedTrainLink) {
    return null;
  }

  return {
    trainId: liveTrainIdFromLink(followedTrainLink),
    station: network.stations.find((station) => station.code === stationCode) ?? null,
  };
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
