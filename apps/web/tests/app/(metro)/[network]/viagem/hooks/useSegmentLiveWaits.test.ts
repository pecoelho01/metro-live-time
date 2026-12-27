// @vitest-environment jsdom

import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSegmentLiveWaits } from "@/app/(metro)/[network]/viagem/hooks/useSegmentLiveWaits";
import type { JourneyResult } from "@/app/(metro)/[network]/viagem/lib/types";
import { getNetworkById } from "@/app/lib/metro/config";
import type { NetworkConfig } from "@/app/lib/metro/types";

const REFRESH_MS = 10_000;
const lisbon = getNetworkById("lisbon");
const porto = getNetworkById("porto");
// Marquês de Pombal → Saldanha pela Amarela (Odivelas, 43) e Saldanha → Oriente pela Vermelha (Aeroporto, 60).
const YELLOW_SEGMENT = { line: "Amarela", codes: ["MP", "PI", "SA"] };
const RED_SEGMENT = { line: "Vermelha", codes: ["SA", "AM", "BV", "OL", "CH", "OS", "CR", "OR"] };
const MARQUES_RECORD = { stop_id: "MP", comboio: "1A", tempoChegada1: 89, destino: "43" };
const SALDANHA_YELLOW_RECORD = { stop_id: "SA", comboio: "1A", tempoChegada1: 304, destino: "43" };
const SALDANHA_RED_RECORD = { stop_id: "SA", comboio: "1C", tempoChegada1: 200, destino: "60" };
const NETWORK_PAYLOAD = { resposta: [MARQUES_RECORD, SALDANHA_YELLOW_RECORD, SALDANHA_RED_RECORD] };

function journey(segments: JourneyResult["segments"], network: NetworkConfig = lisbon): JourneyResult {
  const [origin, destination] = network.stations;
  return {
    origin,
    destination,
    place: {
      type: "station",
      label: destination.name,
      name: destination.name,
      secondaryLabel: "",
      placeType: "station",
      source: "local",
      coordinates: [0, 0],
    },
    segments,
    walkingDistance: 0,
    recommendedExit: null,
  };
}

function stubFetch(respond: (url: string, signal: AbortSignal) => Response | Promise<Response>) {
  const fetchMock = vi.fn(async (url: string, options: RequestInit) => respond(url, options.signal as AbortSignal));
  vi.stubGlobal("fetch", fetchMock);
  return {
    urls: () => fetchMock.mock.calls.map(([url]) => url),
    signals: () => fetchMock.mock.calls.map(([, options]) => options.signal as AbortSignal),
  };
}

async function advance(milliseconds: number) {
  await act(() => vi.advanceTimersByTimeAsync(milliseconds));
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("tempos reais dos troços da viagem", () => {
  it("com dois troços faz um pedido por ciclo e usa a estação e o sentido de cada um", async () => {
    const requests = stubFetch(() => Response.json(NETWORK_PAYLOAD));
    const result = journey([YELLOW_SEGMENT, RED_SEGMENT]);
    const hook = renderHook(() => useSegmentLiveWaits(result, lisbon));

    await advance(0);
    expect(hook.result.current).toEqual({ 0: [89], 1: [200] });
    expect(requests.urls()).toEqual(["/api/waiting/ALL"]);

    await advance(REFRESH_MS);
    expect(requests.urls()).toEqual(["/api/waiting/ALL", "/api/waiting/ALL"]);
  });

  it("com um só troço pede apenas a estação de partida", async () => {
    const requests = stubFetch(() => Response.json({ resposta: [MARQUES_RECORD] }));
    const result = journey([YELLOW_SEGMENT]);
    const hook = renderHook(() => useSegmentLiveWaits(result, lisbon));

    await advance(0);

    expect(hook.result.current).toEqual({ 0: [89] });
    expect(requests.urls()).toEqual(["/api/waiting/MP"]);
  });

  it("um troço sem dados na resposta fica sem tempos reais", async () => {
    const requests = stubFetch(() => Response.json({ resposta: [MARQUES_RECORD] }));
    const result = journey([YELLOW_SEGMENT, RED_SEGMENT]);
    const hook = renderHook(() => useSegmentLiveWaits(result, lisbon));

    await advance(0);

    expect(hook.result.current).toEqual({ 0: [89], 1: [] });
    expect(requests.urls()).toEqual(["/api/waiting/ALL"]);
  });

  it("quando o pedido da rede falha, pede cada estação no mesmo ciclo", async () => {
    const requests = stubFetch((url) => {
      if (url.endsWith("/MP")) return Response.json({ resposta: [MARQUES_RECORD] });
      return Response.json({}, { status: 503 });
    });
    const result = journey([YELLOW_SEGMENT, RED_SEGMENT]);
    const hook = renderHook(() => useSegmentLiveWaits(result, lisbon));

    await advance(0);

    expect(hook.result.current).toEqual({ 0: [89], 1: [] });
    expect(requests.urls()).toEqual(["/api/waiting/ALL", "/api/waiting/MP", "/api/waiting/SA"]);
  });

  it("não faz pedidos com o separador escondido", async () => {
    const requests = stubFetch(() => Response.json(NETWORK_PAYLOAD));
    const result = journey([YELLOW_SEGMENT, RED_SEGMENT]);
    renderHook(() => useSegmentLiveWaits(result, lisbon));
    await advance(0);
    vi.spyOn(document, "hidden", "get").mockReturnValue(true);

    await advance(REFRESH_MS * 3);

    expect(requests.urls()).toHaveLength(1);
  });

  it("ao sair cancela o pedido, sem pedir cada estação nem voltar a atualizar", async () => {
    const requests = stubFetch((_url, signal) => new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason));
    }));
    const result = journey([YELLOW_SEGMENT, RED_SEGMENT]);
    const { unmount } = renderHook(() => useSegmentLiveWaits(result, lisbon));

    unmount();
    await advance(REFRESH_MS * 2);

    expect(requests.signals()[0].aborted).toBe(true);
    expect(requests.urls()).toEqual(["/api/waiting/ALL"]);
  });

  it("não faz pedidos no Porto nem quando a viagem só tem transportes públicos do Google", async () => {
    const requests = stubFetch(() => Response.json(NETWORK_PAYLOAD));
    const portoJourney = journey([{ line: "D", codes: ["P5726"] }, { line: "A", codes: ["P5726"] }], porto);
    const transitJourney = { ...journey([YELLOW_SEGMENT, RED_SEGMENT]), fullTransitOnly: true };
    renderHook(() => useSegmentLiveWaits(portoJourney, porto));
    renderHook(() => useSegmentLiveWaits(transitJourney, lisbon));

    await advance(REFRESH_MS);

    expect(requests.urls()).toEqual([]);
  });
});
