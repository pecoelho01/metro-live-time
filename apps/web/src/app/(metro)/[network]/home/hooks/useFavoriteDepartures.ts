"use client";

import { useEffect, useState } from "react";
import { createDepartureGroups, type DepartureGroup } from "@/app/(metro)/[network]/lib/departures";
import { requestWaitingTimes } from "@/app/(metro)/[network]/lib/waiting-requests";
import type { NetworkConfig, Station } from "@/app/lib/metro/types";
import { isClosedWaitingPayload } from "@/app/lib/metro/waiting";

const FAVORITE_DEPARTURES_REFRESH_MS = 10_000;
// O servidor pode demorar até 8 s (4 s pelos tempos de toda a rede e mais 4 s pelos da estação). O limite cobre essa
// espera e fica abaixo do intervalo de atualização, para um ciclo não cancelar o anterior.
const FAVORITE_DEPARTURES_TIMEOUT_MS = 9_000;

export interface FavoriteDepartureState {
  groups: DepartureGroup[];
  loading: boolean;
  estimatedFallback: boolean;
  isClosed: boolean;
}

export function useFavoriteDepartures(
  stations: Station[],
  network: NetworkConfig,
): Record<string, FavoriteDepartureState> {
  const [departures, setDepartures] = useState<Record<string, FavoriteDepartureState>>({});

  useEffect(() => {
    let isCancelled = false;
    let activeController: AbortController | null = null;

    function setStationState(station: Station, state: FavoriteDepartureState) {
      if (!isCancelled) {
        setDepartures((current) => ({ ...current, [station.code]: state }));
      }
    }

    async function loadStation(station: Station, payloadRequest: Promise<unknown>, controller: AbortController) {
      try {
        const payload = await payloadRequest;
        const groups = createDepartureGroups(payload, station, network);
        const isClosed = isClosedWaitingPayload(payload);
        setStationState(station, {
          groups,
          loading: false,
          estimatedFallback: !isClosed && !groups.some((group) => group.source === "live"),
          isClosed,
        });
      } catch {
        // Um pedido substituído por outro mais recente não deve sobrepor o seu resultado.
        if (activeController !== controller) return;
        setStationState(station, createEstimatedState(station, network));
      }
    }

    async function loadLiveStations() {
      activeController?.abort();
      const controller = new AbortController();
      activeController = controller;
      // O limite cobre o ciclo inteiro: os pedidos por estação depois de uma falha não prolongam a espera.
      const timeout = window.setTimeout(() => controller.abort(), FAVORITE_DEPARTURES_TIMEOUT_MS);

      const loadStationPayload = requestWaitingTimes(stations.map((station) => station.code), controller.signal);
      await Promise.all(
        stations.map((station) => loadStation(station, loadStationPayload(station.code), controller)),
      );
      window.clearTimeout(timeout);
    }

    function refreshAllStations() {
      if (stations.length === 0) return;

      if (network.dataMode === "estimated") {
        stations.forEach((station) => setStationState(station, createEstimatedState(station, network)));
        return;
      }

      void loadLiveStations();
    }

    function refreshVisibleStations() {
      if (!document.hidden) refreshAllStations();
    }

    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDepartures((current) => ({
      ...createLoadingStates(stations, network),
      // Ao acrescentar ou remover um favorito, os outros mantêm os seus tempos.
      ...Object.fromEntries(stations.flatMap(({ code }) => (current[code] ? [[code, current[code]]] : []))),
    }));
    refreshAllStations();

    const timer = window.setInterval(refreshVisibleStations, FAVORITE_DEPARTURES_REFRESH_MS);
    return () => {
      isCancelled = true;
      window.clearInterval(timer);
      activeController?.abort();
    };
  }, [network, stations]);

  return departures;
}

function createEstimatedState(station: Station, network: NetworkConfig): FavoriteDepartureState {
  return {
    groups: createDepartureGroups([], station, network),
    loading: false,
    estimatedFallback: true,
    isClosed: false,
  };
}

function createLoadingStates(
  stations: Station[],
  network: NetworkConfig,
): Record<string, FavoriteDepartureState> {
  const loadingState: FavoriteDepartureState = {
    groups: [],
    loading: true,
    estimatedFallback: network.dataMode === "estimated",
    isClosed: false,
  };
  return Object.fromEntries(stations.map((station) => [station.code, loadingState]));
}
