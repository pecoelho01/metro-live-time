"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createDepartureGroups, type DepartureGroup } from "@/app/(metro)/[network]/lib/departures";
import { startVisiblePolling } from "@/app/(metro)/[network]/lib/visible-polling";
import type { NetworkConfig, Station } from "@/app/lib/metro/types";
import { isClosedWaitingPayload } from "@/app/lib/metro/waiting";

const DEPARTURES_REFRESH_INTERVAL_MS = 10_000;
const REUSABLE_REQUEST_MAX_AGE_MS = 5_000;

interface DeparturesSnapshot {
  groups: DepartureGroup[];
  estimatedFallback: boolean;
  isClosed: boolean;
  updatedAt: Date | null;
}

interface DeparturesState extends DeparturesSnapshot {
  loading: boolean;
  refresh: () => Promise<void>;
}

interface DeparturesRequest {
  stationCode: string;
  startedAt: number;
  response: Promise<DeparturesSnapshot>;
  /** Preenchido quando a resposta chega. */
  snapshot: DeparturesSnapshot | null;
}

// Escolher uma estação na página inicial pede os tempos e abre a página da estação, que monta outro explorador.
// O último pedido fica guardado para essa página não o repetir. Só é escrito no browser, nunca no servidor.
let lastRequest: DeparturesRequest | null = null;

export function useDepartures(station: Station | null, network: NetworkConfig): DeparturesState {
  const [snapshot, setSnapshot] = useState(() => initialSnapshot(station, network));
  const [loading, setLoading] = useState(Boolean(station) && !snapshot.updatedAt);
  const lastRequestAt = useRef(0);
  const activeStation = useRef(station);
  const [shownStation, setShownStation] = useState(station);

  // Ao trocar de estação sem desmontar, os tempos da anterior saem logo, antes de o ecrã ser desenhado.
  if (shownStation !== station) {
    const nextSnapshot = initialSnapshot(station, network);
    setShownStation(station);
    setSnapshot(nextSnapshot);
    setLoading(Boolean(station) && !nextSnapshot.updatedAt);
  }

  const load = useCallback(async (reusableRequest: DeparturesRequest | null) => {
    if (!station) {
      setSnapshot((current) => ({ ...current, groups: [], isClosed: false }));
      setLoading(false);
      return;
    }

    if (network.dataMode === "estimated") {
      lastRequestAt.current = Date.now();
      setSnapshot(createSnapshot([], station, network));
      setLoading(false);
      return;
    }

    const request = reusableRequest ?? startRequest(station, network);
    lastRequestAt.current = request.startedAt;
    if (!request.snapshot) setLoading(true);
    const nextSnapshot = request.snapshot ?? await settledSnapshot(request, station, network);
    // Uma resposta atrasada não pode mostrar os tempos de outra estação.
    if (activeStation.current !== station) return;

    setSnapshot(nextSnapshot);
    setLoading(false);
  }, [network, station]);

  const refresh = useCallback(() => load(null), [load]);

  useEffect(() => {
    activeStation.current = station;
    // Inicia a sincronização e o polling sempre que muda a estação selecionada.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(findReusableRequest(station, network));
    if (!station) return;

    return startVisiblePolling({
      refresh,
      intervalMs: DEPARTURES_REFRESH_INTERVAL_MS,
      getLastRequestAt: () => lastRequestAt.current,
    });
  }, [load, network, refresh, station]);

  return { ...snapshot, loading, refresh };
}

function initialSnapshot(station: Station | null, network: NetworkConfig): DeparturesSnapshot {
  return findReusableRequest(station, network)?.snapshot
    ?? { groups: [], estimatedFallback: network.dataMode === "estimated", isClosed: false, updatedAt: null };
}

function findReusableRequest(station: Station | null, network: NetworkConfig) {
  if (!lastRequest || network.dataMode === "estimated" || lastRequest.stationCode !== station?.code) return null;

  const age = Date.now() - lastRequest.startedAt;
  // Uma idade negativa significa que o relógio do dispositivo andou para trás.
  return age >= 0 && age < REUSABLE_REQUEST_MAX_AGE_MS ? lastRequest : null;
}

function startRequest(station: Station, network: NetworkConfig) {
  const request: DeparturesRequest = {
    stationCode: station.code,
    startedAt: Date.now(),
    response: fetchSnapshot(station, network),
    snapshot: null,
  };
  lastRequest = request;
  return request;
}

/** Espera pela resposta. Uma falha mostra estimativas e deixa de poder ser reutilizada. */
async function settledSnapshot(request: DeparturesRequest, station: Station, network: NetworkConfig) {
  try {
    request.snapshot = await request.response;
    return request.snapshot;
  } catch {
    if (lastRequest === request) lastRequest = null;
    return createSnapshot([], station, network);
  }
}

async function fetchSnapshot(station: Station, network: NetworkConfig) {
  const response = await fetch(`/api/waiting/${encodeURIComponent(station.code)}`, { cache: "no-store" });
  const payload: unknown = await response.json();
  if (!response.ok) throw new Error("Não foi possível consultar os tempos reais.");
  return createSnapshot(payload, station, network);
}

function createSnapshot(payload: unknown, station: Station, network: NetworkConfig): DeparturesSnapshot {
  const groups = createDepartureGroups(payload, station, network);
  const isClosed = isClosedWaitingPayload(payload);
  return {
    groups,
    estimatedFallback: !isClosed && !groups.some((group) => group.source === "live"),
    isClosed,
    updatedAt: new Date(),
  };
}
