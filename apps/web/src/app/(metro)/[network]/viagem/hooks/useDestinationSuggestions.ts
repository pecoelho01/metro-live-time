"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  createStationSuggestion,
  PlaceSearchError,
  searchPlacePredictions,
} from "@/app/(metro)/[network]/viagem/lib/journey-search";
import type { DestinationSuggestion } from "@/app/(metro)/[network]/viagem/lib/types";
import { normalizeText } from "@/app/lib/text";
import type { NetworkConfig } from "@/app/lib/metro/types";

const MINIMUM_LOCAL_QUERY_LENGTH = 2;
const MINIMUM_REMOTE_QUERY_LENGTH = 3;
const REMOTE_SEARCH_DELAY_MS = 450;
const MAXIMUM_LOCAL_SUGGESTIONS = 5;
const MAXIMUM_SUGGESTIONS = 6;

export type DestinationSearchStatus =
  | "idle"
  | "too-short"
  | "loading"
  | "results"
  | "empty"
  | "not-configured"
  | "rate-limited"
  | "unavailable";

export interface DestinationSearchRequest {
  controller: AbortController;
  timer: number | null;
}

export function useDestinationSuggestions(
  input: string,
  selection: DestinationSuggestion | null,
  network: NetworkConfig,
  sessionToken: string,
) {
  const [suggestions, setSuggestions] = useState<DestinationSuggestion[]>([]);
  const [status, setStatus] = useState<DestinationSearchStatus>("idle");
  const activeSearch = useRef<DestinationSearchRequest | null>(null);

  // Os espaços nas pontas não mudam a pesquisa, por isso não devem repetir o pedido pago à Google Places.
  const query = input.trim();
  const localSuggestions = useMemo(() => findLocalSuggestions(query, network), [query, network]);

  useEffect(() => {
    const isCurrentSelection = selection?.label === query;
    // Repõe imediatamente as sugestões locais antes de iniciar a pesquisa remota.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSuggestions(localSuggestions);

    if (!query || isCurrentSelection) {
      setStatus("idle");
      return;
    }
    if (query.length < MINIMUM_REMOTE_QUERY_LENGTH) {
      setStatus(localSuggestions.length > 0 ? "results" : "too-short");
      return;
    }
    if (!sessionToken) {
      setStatus("loading");
      return;
    }

    const controller = new AbortController();
    setStatus("loading");
    const searchRequest: DestinationSearchRequest = { controller, timer: null };

    async function runRemoteSearch() {
      searchRequest.timer = null;
      try {
        const remoteSuggestions = await searchPlacePredictions(query, network, sessionToken, controller.signal);
        if (controller.signal.aborted) {
          return;
        }

        const combinedSuggestions = mergeSuggestions(localSuggestions, remoteSuggestions);
        setSuggestions(combinedSuggestions);
        setStatus(combinedSuggestions.length > 0 ? "results" : "empty");
      } catch (error) {
        if (!controller.signal.aborted) {
          setStatus(searchErrorStatus(error));
        }
      }
    }

    // Espera que o utilizador pare de escrever para não gastar pedidos à Google Places.
    searchRequest.timer = window.setTimeout(runRemoteSearch, REMOTE_SEARCH_DELAY_MS);
    activeSearch.current = searchRequest;

    return () => {
      cancelDestinationSearch(searchRequest);
      if (activeSearch.current === searchRequest) {
        activeSearch.current = null;
      }
    };
  }, [query, localSuggestions, network, selection?.label, sessionToken]);

  function clearSuggestions() {
    cancelDestinationSearch(activeSearch.current);
    activeSearch.current = null;
    setSuggestions([]);
    setStatus("idle");
  }

  return { suggestions, status, clearSuggestions };
}

export function cancelDestinationSearch(searchRequest: DestinationSearchRequest | null) {
  if (!searchRequest) {
    return;
  }
  if (searchRequest.timer !== null) {
    window.clearTimeout(searchRequest.timer);
    searchRequest.timer = null;
  }
  searchRequest.controller.abort();
}

export function mergeSuggestions(
  localSuggestions: DestinationSuggestion[],
  remoteSuggestions: DestinationSuggestion[],
): DestinationSuggestion[] {
  const localNames = new Set(localSuggestions.map((suggestion) => normalizeText(suggestion.name)));
  const uniqueRemoteSuggestions = remoteSuggestions.filter(
    (suggestion) => !localNames.has(normalizeText(suggestion.name)),
  );

  return [...localSuggestions, ...uniqueRemoteSuggestions].slice(0, MAXIMUM_SUGGESTIONS);
}

function findLocalSuggestions(input: string, network: NetworkConfig): DestinationSuggestion[] {
  const query = normalizeText(input);
  if (query.length < MINIMUM_LOCAL_QUERY_LENGTH) {
    return [];
  }

  return network.stations
    .filter((station) => (normalizeText(`${station.name} ${station.code}`).includes(query)))
    .flatMap((station) => {
      const suggestion = createStationSuggestion(station, network);
      return suggestion ? [suggestion] : [];
    })
    .slice(0, MAXIMUM_LOCAL_SUGGESTIONS);
}

function searchErrorStatus(error: unknown): DestinationSearchStatus {
  if (!(error instanceof PlaceSearchError)) {
    return "unavailable";
  }
  if (error.code === "places_not_configured") {
    return "not-configured";
  }
  if (error.code === "places_rate_limited") {
    return "rate-limited";
  }
  return "unavailable";
}
