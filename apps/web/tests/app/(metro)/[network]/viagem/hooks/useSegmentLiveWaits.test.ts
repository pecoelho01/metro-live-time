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
const RED_SEGMENT = { line: "Vermelha", codes: ["SA", "AM", "OL", "BV", "CH", "OS", "CR", "OR"] };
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
    expect(hook.result.current).toEqual({ waitsBySegment: { 0: [89], 1: [200] }, isClosed: false });
    expect(requests.urls()).toEqual(["/api/waiting/ALL"]);

    await advance(REFRESH_MS);
    expect(requests.urls()).toEqual(["/api/waiting/ALL", "/api/waiting/ALL"]);
  });

  it("com um só troço pede apenas a estação de partida", async () => {
    const requests = stubFetch(() => Response.json({ resposta: [MARQUES_RECORD] }));
    const result = journey([YELLOW_SEGMENT]);
    const hook = renderHook(() => useSegmentLiveWaits(result, lisbon));

    await advance(0);

    expect(hook.result.current).toEqual({ waitsBySegment: { 0: [89] }, isClosed: false });
    expect(requests.urls()).toEqual(["/api/waiting/MP"]);
  });

  // Rato → Odivelas, Rato → Campo Grande e Odivelas → Rato, com serviços parciais na Amarela.
  it.each([
    { train: "que termina antes do destino", codes: ["RA", "MP", "OD"], destino: "45", waits: [] },
    { train: "que termina no destino", codes: ["RA", "MP", "CG"], destino: "45", waits: [120] },
    { train: "que passa pelo destino", codes: ["RA", "MP", "CG"], destino: "44", waits: [120] },
    { train: "que segue até ao terminal", codes: ["RA", "MP", "OD"], destino: "43", waits: [120] },
    { train: "que termina antes, no outro sentido", codes: ["OD", "SR", "RA"], destino: "45", waits: [] },
    { train: "que passa pelo destino, no outro sentido", codes: ["OD", "SR", "CG"], destino: "46", waits: [120] },
    { train: "do sentido contrário", codes: ["CG", "QC", "OD"], destino: "48", waits: [] },
    { train: "com destino desconhecido", codes: ["RA", "MP", "OD"], destino: "99", waits: [] },
    { train: "sem destino", codes: ["RA", "MP", "OD"], destino: undefined, waits: [] },
  ])("comboio $train: tempos $waits", async ({ codes, destino, waits }) => {
    const record = { stop_id: codes[0], linha: "Amarela", comboio: "1A", tempoChegada1: 120, destino };
    stubFetch(() => Response.json({ resposta: [record] }));
    const result = journey([{ line: "Amarela", codes }]);
    const hook = renderHook(() => useSegmentLiveWaits(result, lisbon));

    await advance(0);

    expect(hook.result.current).toEqual({ waitsBySegment: { 0: waits }, isClosed: false });
  });

  it("ignora o comboio parcial e mantém o seguinte, que chega ao destino", async () => {
    const partialTrain = { stop_id: "RA", comboio: "1A", tempoChegada1: 60, destino: "45" };
    const fullTrain = { stop_id: "RA", comboio: "2A", tempoChegada1: 480, destino: "43" };
    stubFetch(() => Response.json({ resposta: [partialTrain, fullTrain] }));
    const result = journey([{ line: "Amarela", codes: ["RA", "MP", "OD"] }]);
    const hook = renderHook(() => useSegmentLiveWaits(result, lisbon));

    await advance(0);

    expect(hook.result.current).toEqual({ waitsBySegment: { 0: [480] }, isClosed: false });
  });

  it("um troço sem dados na resposta fica sem tempos reais", async () => {
    const requests = stubFetch(() => Response.json({ resposta: [MARQUES_RECORD] }));
    const result = journey([YELLOW_SEGMENT, RED_SEGMENT]);
    const hook = renderHook(() => useSegmentLiveWaits(result, lisbon));

    await advance(0);

    expect(hook.result.current).toEqual({ waitsBySegment: { 0: [89], 1: [] }, isClosed: false });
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

    expect(hook.result.current).toEqual({ waitsBySegment: { 0: [89], 1: [] }, isClosed: false });
    expect(requests.urls()).toEqual(["/api/waiting/ALL", "/api/waiting/MP", "/api/waiting/SA"]);
  });

  it("indica a circulação encerrada e deixa de o fazer quando reabre", async () => {
    let payload: unknown = { resposta: [], isClosed: true };
    stubFetch(() => Response.json(payload));
    const result = journey([YELLOW_SEGMENT, RED_SEGMENT]);
    const hook = renderHook(() => useSegmentLiveWaits(result, lisbon));

    await advance(0);
    expect(hook.result.current).toEqual({ waitsBySegment: { 0: [], 1: [] }, isClosed: true });

    payload = NETWORK_PAYLOAD;
    await advance(REFRESH_MS);
    expect(hook.result.current).toEqual({ waitsBySegment: { 0: [89], 1: [200] }, isClosed: false });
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
