// @vitest-environment jsdom

import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useFavoriteDepartures } from "@/app/(metro)/[network]/home/hooks/useFavoriteDepartures";
import { getNetworkById } from "@/app/lib/metro/config";
import type { NetworkConfig } from "@/app/lib/metro/types";

const REFRESH_MS = 10_000;
const TIMEOUT_MS = 9_000;
// O máximo que o servidor demora: 4 s pelos tempos de toda a rede e mais 4 s pelos da estação.
const SLOWEST_RESPONSE_MS = 8_000;
const NOON_IN_LISBON = new Date("2026-01-15T12:00:00Z");
const lisbon = getNetworkById("lisbon");
const porto = getNetworkById("porto");
// Os dois comboios seguem para Odivelas (destino 43); só o tempo os distingue.
const MARQUES_RECORD = { stop_id: "MP", comboio: "1A", tempoChegada1: 89, destino: "43" };
const SALDANHA_RECORD = { stop_id: "SA", comboio: "1A", tempoChegada1: 304, destino: "43" };
const NETWORK_PAYLOAD = { resposta: [MARQUES_RECORD, SALDANHA_RECORD] };

function stationsOf(network: NetworkConfig, codes: string[]) {
  return network.stations.filter((station) => codes.includes(station.code));
}

function stubFetch(respond: (url: string, signal: AbortSignal) => Response | Promise<Response>) {
  const fetchMock = vi.fn(async (url: string, options: RequestInit) => respond(url, options.signal as AbortSignal));
  vi.stubGlobal("fetch", fetchMock);
  return {
    urls: () => fetchMock.mock.calls.map(([url]) => url),
    signals: () => fetchMock.mock.calls.map(([, options]) => options.signal as AbortSignal),
  };
}

/** Pedido que nunca responde e só termina quando é cancelado, como o `fetch` real. */
function pendingUntilAborted(signal: AbortSignal) {
  return new Promise<Response>((_resolve, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason));
  });
}

/** Resposta válida que chega ao fim de algum tempo, se o pedido não for cancelado antes. */
function respondAfter(milliseconds: number, payload: unknown, signal: AbortSignal) {
  return new Promise<Response>((resolve, reject) => {
    setTimeout(() => resolve(Response.json(payload)), milliseconds);
    signal.addEventListener("abort", () => reject(signal.reason));
  });
}

function renderFavorites(codes: string[], network = lisbon) {
  const stations = stationsOf(network, codes);
  return renderHook(() => useFavoriteDepartures(stations, network));
}

type FavoritesResult = ReturnType<typeof renderFavorites>["result"];

function liveSeconds(result: FavoritesResult, stationCode: string) {
  return result.current[stationCode].groups
    .flatMap((group) => group.trains)
    .filter((train) => train.source === "live")
    .map((train) => train.seconds);
}

async function advance(milliseconds: number) {
  await act(() => vi.advanceTimersByTimeAsync(milliseconds));
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOON_IN_LISBON });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("tempos dos favoritos", () => {
  it("faz um pedido por ciclo e mostra a cada estação só os seus tempos", async () => {
    const requests = stubFetch(() => Response.json(NETWORK_PAYLOAD));
    const { result } = renderFavorites(["MP", "SA"]);
    expect(result.current.MP.loading).toBe(true);

    await advance(0);
    expect(liveSeconds(result, "MP")).toEqual([89]);
    expect(liveSeconds(result, "SA")).toEqual([304]);
    expect(requests.urls()).toEqual(["/api/waiting/ALL"]);

    await advance(REFRESH_MS);
    expect(requests.urls()).toEqual(["/api/waiting/ALL", "/api/waiting/ALL"]);
  });

  it("com um só favorito pede apenas essa estação", async () => {
    const requests = stubFetch(() => Response.json({ resposta: [MARQUES_RECORD] }));
    const { result } = renderFavorites(["MP"]);

    await advance(0);

    expect(liveSeconds(result, "MP")).toEqual([89]);
    expect(requests.urls()).toEqual(["/api/waiting/MP"]);
  });

  it("mostra a estimativa só na estação que falta na resposta", async () => {
    const requests = stubFetch(() => Response.json({ resposta: [MARQUES_RECORD] }));
    const { result } = renderFavorites(["MP", "SA"]);

    await advance(0);

    expect(result.current.MP.estimatedFallback).toBe(false);
    expect(result.current.SA).toMatchObject({ loading: false, estimatedFallback: true });
    expect(result.current.SA.groups).not.toHaveLength(0);
    expect(requests.urls()).toEqual(["/api/waiting/ALL"]);
  });

  it("depois de uma falha geral, cada estação é atualizada sem esperar pelas outras", async () => {
    const requests = stubFetch((url, signal) => {
      if (url.endsWith("/ALL")) return Response.json({}, { status: 503 });
      if (url.endsWith("/MP")) return Response.json({ resposta: [MARQUES_RECORD] });
      return pendingUntilAborted(signal);
    });
    const { result } = renderFavorites(["MP", "SA"]);

    await advance(0);
    expect(liveSeconds(result, "MP")).toEqual([89]);
    expect(result.current.SA.loading).toBe(true);
    expect(requests.urls().sort()).toEqual(["/api/waiting/ALL", "/api/waiting/MP", "/api/waiting/SA"]);

    await advance(TIMEOUT_MS);
    expect(result.current.SA).toMatchObject({ loading: false, estimatedFallback: true });
  });

  it("mostra estimativas ao fim do tempo limite, sem mais pedidos, quando não há resposta", async () => {
    const requests = stubFetch((_url, signal) => pendingUntilAborted(signal));
    const { result } = renderFavorites(["MP", "SA"]);

    await advance(TIMEOUT_MS);

    expect(result.current.MP).toMatchObject({ loading: false, estimatedFallback: true });
    expect(result.current.SA).toMatchObject({ loading: false, estimatedFallback: true });
    expect(requests.urls()).toEqual(["/api/waiting/ALL"]);
  });

  it("usa uma resposta válida que demora 5 segundos", async () => {
    const requests = stubFetch((_url, signal) => respondAfter(5_000, NETWORK_PAYLOAD, signal));
    const { result } = renderFavorites(["MP", "SA"]);

    await advance(4_999);
    expect(result.current.MP.loading).toBe(true);

    await advance(1);
    expect(liveSeconds(result, "MP")).toEqual([89]);
    expect(liveSeconds(result, "SA")).toEqual([304]);
    expect(requests.urls()).toEqual(["/api/waiting/ALL"]);
  });

  it("a atualização periódica não cancela pedidos lentos dentro do limite", async () => {
    let answeredRequests = 0;
    const requests = stubFetch(async (_url, signal) => {
      const response = await respondAfter(SLOWEST_RESPONSE_MS, NETWORK_PAYLOAD, signal);
      answeredRequests += 1;
      return response;
    });
    const { result } = renderFavorites(["MP", "SA"]);

    await advance(REFRESH_MS * 2 + SLOWEST_RESPONSE_MS);

    expect(liveSeconds(result, "MP")).toEqual([89]);
    expect(requests.urls()).toHaveLength(3);
    expect(answeredRequests).toBe(3);
  });

  it("mantém os tempos reais anteriores só até ao limite do pedido seguinte", async () => {
    let isResponding = true;
    stubFetch((_url, signal) => (isResponding ? Response.json(NETWORK_PAYLOAD) : pendingUntilAborted(signal)));
    const { result } = renderFavorites(["MP", "SA"]);
    await advance(0);
    isResponding = false;

    await advance(REFRESH_MS + TIMEOUT_MS - 1);
    expect(liveSeconds(result, "MP")).toEqual([89]);

    await advance(1);
    expect(liveSeconds(result, "MP")).toEqual([]);
    expect(result.current.MP).toMatchObject({ loading: false, estimatedFallback: true });
  });

  it("uma atualização não volta a pôr um favorito sem partidas à espera", async () => {
    // De madrugada não há comboios, nem reais nem no horário.
    vi.setSystemTime(new Date("2026-01-15T02:30:00Z"));
    stubFetch(() => Response.json({ resposta: [] }));
    const { result } = renderFavorites(["MP"]);
    await advance(0);
    expect(result.current.MP).toMatchObject({ groups: [], loading: false });

    stubFetch((_url, signal) => pendingUntilAborted(signal));
    await advance(REFRESH_MS);

    expect(result.current.MP.loading).toBe(false);
  });

  it("ao mudar a lista, só o favorito novo fica à espera", async () => {
    stubFetch(() => Response.json({ resposta: [MARQUES_RECORD] }));
    const { result, rerender } = renderHook(({ stations }) => useFavoriteDepartures(stations, lisbon), {
      initialProps: { stations: stationsOf(lisbon, ["MP"]) },
    });
    await advance(0);
    stubFetch((_url, signal) => pendingUntilAborted(signal));

    rerender({ stations: stationsOf(lisbon, ["MP", "SA"]) });

    expect(result.current.MP.loading).toBe(false);
    expect(liveSeconds(result, "MP")).toEqual([89]);
    expect(result.current.SA.loading).toBe(true);

    rerender({ stations: stationsOf(lisbon, ["SA"]) });

    expect(Object.keys(result.current)).toEqual(["SA"]);
  });

  it("não faz pedidos com o separador escondido", async () => {
    const requests = stubFetch(() => Response.json(NETWORK_PAYLOAD));
    renderFavorites(["MP", "SA"]);
    await advance(0);
    const isHidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);

    await advance(REFRESH_MS * 3);
    expect(requests.urls()).toHaveLength(1);

    isHidden.mockReturnValue(false);
    await advance(REFRESH_MS);
    expect(requests.urls()).toHaveLength(2);
  });

  it("cancela o pedido e para as atualizações ao sair", async () => {
    const requests = stubFetch((_url, signal) => pendingUntilAborted(signal));
    const { unmount } = renderFavorites(["MP", "SA"]);

    unmount();
    await advance(REFRESH_MS * 2);

    expect(requests.signals()[0].aborted).toBe(true);
    expect(requests.urls()).toEqual(["/api/waiting/ALL"]);
  });

  it("com a circulação encerrada não estima, recupera e volta a estimar numa falha", async () => {
    let respond = () => Response.json({ resposta: [], isClosed: true });
    stubFetch(() => respond());
    const { result } = renderFavorites(["MP", "SA"]);

    await advance(0);
    expect(result.current.MP).toEqual({ groups: [], loading: false, estimatedFallback: false, isClosed: true });
    expect(result.current.SA).toEqual(result.current.MP);

    respond = () => Response.json(NETWORK_PAYLOAD);
    await advance(REFRESH_MS);
    expect(result.current.MP.isClosed).toBe(false);
    expect(liveSeconds(result, "MP")).toEqual([89]);

    respond = () => Response.json({}, { status: 503 });
    await advance(REFRESH_MS);
    expect(result.current.MP).toMatchObject({ isClosed: false, estimatedFallback: true });
  });

  it("no Porto mostra estimativas sem pedidos", async () => {
    const requests = stubFetch(() => Response.json(NETWORK_PAYLOAD));
    const codes = porto.stations.slice(0, 2).map((station) => station.code);
    const { result } = renderFavorites(codes, porto);

    await advance(REFRESH_MS);

    for (const code of codes) {
      expect(result.current[code]).toMatchObject({ loading: false, estimatedFallback: true });
    }
    expect(requests.urls()).toEqual([]);
  });

  it("não faz pedidos sem favoritos", async () => {
    const requests = stubFetch(() => Response.json(NETWORK_PAYLOAD));
    renderFavorites([]);

    await advance(REFRESH_MS);

    expect(requests.urls()).toEqual([]);
  });
});
