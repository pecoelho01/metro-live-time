/** @vitest-environment jsdom */

import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cancelDestinationSearch,
  type DestinationSearchRequest,
  useDestinationSuggestions,
} from "@/app/(metro)/[network]/viagem/hooks/useDestinationSuggestions";
import {
  PlaceSearchError,
  searchPlacePredictions,
} from "@/app/(metro)/[network]/viagem/lib/journey-search";
import type { DestinationSuggestion } from "@/app/(metro)/[network]/viagem/lib/types";
import { getNetworkById } from "@/app/lib/metro/config";

vi.mock("@/app/(metro)/[network]/viagem/lib/journey-search", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("@/app/(metro)/[network]/viagem/lib/journey-search")
  >();
  return { ...actual, searchPlacePredictions: vi.fn() };
});

const searchPlacePredictionsMock = vi.mocked(searchPlacePredictions);
const network = getNetworkById("lisbon");
const sessionToken = "123e4567-e89b-42d3-a456-426614174000";
const remoteSuggestion: DestinationSuggestion = {
  type: "place",
  label: "ISCTE",
  name: "ISCTE",
  secondaryLabel: "Lisboa",
  placeType: "university",
  source: "google",
  placeId: "ChIJ-valid-place-id",
};

describe("cancelamento da pesquisa de destinos", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("cancela o debounce e o pedido remoto ao fechar as sugestões", () => {
    const searchStarted = vi.fn();
    const searchRequest: DestinationSearchRequest = {
      controller: new AbortController(),
      timer: window.setTimeout(searchStarted, 450),
    };

    cancelDestinationSearch(searchRequest);
    vi.advanceTimersByTime(450);

    expect(searchStarted).not.toHaveBeenCalled();
    expect(searchRequest.timer).toBeNull();
    expect(searchRequest.controller.signal.aborted).toBe(true);
  });

  it("combina sugestões locais e remotas e entra no estado results", async () => {
    searchPlacePredictionsMock.mockResolvedValue([remoteSuggestion]);

    const { result } = renderDestinationSuggestions("Alameda");
    await finishDebounce();

    expect(result.current.status).toBe("results");
    expect(result.current.suggestions.map(({ label }) => label)).toEqual(["Alameda", "ISCTE"]);
  });

  it("entra no estado empty quando não encontra sugestões", async () => {
    searchPlacePredictionsMock.mockResolvedValue([]);

    const { result } = renderDestinationSuggestions("Destino inexistente");
    await finishDebounce();

    expect(result.current.status).toBe("empty");
    expect(result.current.suggestions).toEqual([]);
  });

  it.each([
    ["places_not_configured", "not-configured"],
    ["places_rate_limited", "rate-limited"],
    ["places_unavailable", "unavailable"],
  ] as const)(
    "traduz o erro %s para o estado %s",
    async (errorCode, expectedStatus) => {
      searchPlacePredictionsMock.mockRejectedValue(new PlaceSearchError(errorCode));

      const { result } = renderDestinationSuggestions("ISCTE");
      await finishDebounce();

      expect(result.current.status).toBe(expectedStatus);
    },
  );

  it("não repete o pedido nem perde as sugestões ao acrescentar um espaço no fim", async () => {
    searchPlacePredictionsMock.mockResolvedValue([remoteSuggestion]);

    const { result, rerender } = renderDestinationSuggestions("Rossio");
    await finishDebounce();
    const suggestionsBeforeSpace = result.current.suggestions;
    expect(suggestionsBeforeSpace).toContainEqual(remoteSuggestion);

    rerender({ input: "Rossio " });
    expect(result.current.status).toBe("results");
    expect(result.current.suggestions).toEqual(suggestionsBeforeSpace);

    await finishDebounce();
    expect(searchPlacePredictionsMock).toHaveBeenCalledTimes(1);
    expect(result.current.suggestions).toEqual(suggestionsBeforeSpace);
  });

  it("volta a pesquisar quando o texto continua depois do espaço", async () => {
    searchPlacePredictionsMock.mockResolvedValue([remoteSuggestion]);

    const { rerender } = renderDestinationSuggestions("Rossio");
    await finishDebounce();
    rerender({ input: "Rossio " });
    rerender({ input: "Rossio s" });
    await finishDebounce();

    expect(searchPlacePredictionsMock.mock.calls.map(([query]) => query)).toEqual(["Rossio", "Rossio s"]);
  });

  it("mantém a pesquisa quando o espaço é escrito antes do fim do debounce", async () => {
    searchPlacePredictionsMock.mockResolvedValue([remoteSuggestion]);

    const { result, rerender } = renderDestinationSuggestions("Rossio");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    rerender({ input: "Rossio " });
    await finishDebounce();

    expect(searchPlacePredictionsMock.mock.calls.map(([query]) => query)).toEqual(["Rossio"]);
    expect(result.current.status).toBe("results");
    expect(result.current.suggestions).toContainEqual(remoteSuggestion);
  });
});

function renderDestinationSuggestions(initialInput: string) {
  return renderHook(({ input }) => (useDestinationSuggestions(input, null, network, sessionToken)), {
    initialProps: { input: initialInput },
  });
}

async function finishDebounce() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(450);
  });
}
