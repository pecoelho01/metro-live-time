// @vitest-environment jsdom

import { act, cleanup, renderHook } from "@testing-library/react";
import { useLayoutEffect } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useDepartures } from "@/app/(metro)/[network]/home/hooks/useDepartures";
import { getNetworkById } from "@/app/lib/metro/config";
import { setTabHidden } from "../../../../../helpers/tab-visibility";
import marquesDePombalWaiting from "../../../../../e2e/fixtures/data/lisboa/waiting-marques-de-pombal.json";

const REFRESH_MS = 10_000;
const REUSE_MS = 5_000;
const ONE_HOUR_MS = 3_600_000;
const lisbon = getNetworkById("lisbon");
const porto = getNetworkById("porto");
const secondStation = lisbon.stations[1];
const marquesDePombal = findStation("MP");
const fetchMock = vi.fn<typeof fetch>();

// O último pedido fica guardado no módulo: cada teste começa uma hora depois do anterior para não o reutilizar.
let testStart = new Date("2026-01-15T12:00:00Z").getTime();

function findStation(code: string) {
  const station = lisbon.stations.find((candidate) => candidate.code === code);
  if (!station) throw new Error(`Estação ${code} inexistente.`);
  return station;
}

async function advance(milliseconds: number) {
  await act(() => vi.advanceTimersByTimeAsync(milliseconds));
}

async function changeTabHidden(isHidden: boolean) {
  await act(async () => setTabHidden(isHidden));
}

async function renderDepartures(network = lisbon) {
  const view = renderHook(({ station }) => useDepartures(station, network), {
    initialProps: { station: network.stations[0] },
  });
  await advance(0);
  return view;
}

beforeEach(() => {
  testStart += ONE_HOUR_MS;
  vi.useFakeTimers({ now: testStart });
  fetchMock.mockImplementation(async () => Response.json({ resposta: [] }));
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  setTabHidden(false);
  fetchMock.mockReset();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("tempos da estação ao voltar à aplicação", () => {
  it("pede logo os tempos depois de uma ausência longa e só repete um intervalo depois", async () => {
    await renderDepartures();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await changeTabHidden(true);
    await advance(REFRESH_MS * 1.5);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await changeTabHidden(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await advance(REFRESH_MS - 1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await advance(1);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("conta com o pedido feito à mão para decidir se atualiza ao voltar", async () => {
    const { result } = await renderDepartures();
    await advance(9_000);
    await act(() => result.current.refresh());
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await changeTabHidden(true);
    await advance(3_000);
    await changeTabHidden(false);

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("ao mudar de estação só atualiza a nova", async () => {
    const { rerender } = await renderDepartures();
    rerender({ station: secondStation });
    await advance(0);
    fetchMock.mockClear();

    await changeTabHidden(true);
    await advance(REFRESH_MS * 1.5);
    await changeTabHidden(false);

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([`/api/waiting/${secondStation.code}`]);
  });

  it("não faz pedidos depois de sair da página", async () => {
    const { unmount } = await renderDepartures();
    unmount();

    await changeTabHidden(true);
    await advance(REFRESH_MS * 2);
    await changeTabHidden(false);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("no Porto volta a calcular as estimativas sem fazer pedidos", async () => {
    const { result } = await renderDepartures(porto);
    const initialUpdate = result.current.updatedAt;

    await changeTabHidden(true);
    await advance(REFRESH_MS * 1.5);
    await changeTabHidden(false);

    expect(result.current.updatedAt).not.toEqual(initialUpdate);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("pedido partilhado entre a página inicial e a página da estação", () => {
  const LATENCY_MS = 300;

  function mountStation(station = marquesDePombal, network = lisbon) {
    return renderHook(() => useDepartures(station, network));
  }

  function respondAfterLatency(createResponse: () => Response) {
    fetchMock.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, LATENCY_MS));
      return createResponse();
    });
  }

  beforeEach(() => {
    respondAfterLatency(() => Response.json(marquesDePombalWaiting));
  });

  it("espera pelo pedido em curso, mesmo que quem o fez já tenha saído", async () => {
    const home = mountStation();
    await advance(100);
    const stationPage = mountStation();
    expect(stationPage.result.current.loading).toBe(true);
    home.unmount();

    await advance(LATENCY_MS - 100);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(stationPage.result.current).toMatchObject({ loading: false, estimatedFallback: false });
    expect(stationPage.result.current.updatedAt).toEqual(new Date(testStart + LATENCY_MS));
  });

  it("mostra logo a resposta já recebida, com a hora original e sem estado de carregamento", async () => {
    const home = mountStation();
    await advance(2_000);
    const renderedStates: ReturnType<typeof useDepartures>[] = [];

    renderHook(() => {
      const departures = useDepartures(marquesDePombal, lisbon);
      renderedStates.push(departures);
    });
    await advance(0);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    for (const state of renderedStates) {
      expect(state).toMatchObject({ loading: false, estimatedFallback: false });
      expect(state.groups).toEqual(home.result.current.groups);
      expect(state.updatedAt).toEqual(new Date(testStart + LATENCY_MS));
    }
  });

  it("volta a pedir quando o pedido começou há 5 segundos", async () => {
    mountStation().unmount();
    await advance(REUSE_MS - 1);
    mountStation().unmount();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await advance(1);
    mountStation();

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("não reutiliza um pedido falhado", async () => {
    respondAfterLatency(() => Response.json({}, { status: 503 }));
    const home = mountStation();
    await advance(LATENCY_MS);
    expect(home.result.current.estimatedFallback).toBe(true);
    respondAfterLatency(() => Response.json(marquesDePombalWaiting));

    const stationPage = mountStation();
    expect(stationPage.result.current.loading).toBe(true);
    await advance(LATENCY_MS);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(stationPage.result.current.estimatedFallback).toBe(false);
  });

  it("não reutiliza o pedido de outra estação", async () => {
    mountStation();
    await advance(LATENCY_MS);
    const otherStation = mountStation(secondStation);

    expect(otherStation.result.current).toMatchObject({ loading: true, groups: [] });
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(["/api/waiting/MP", `/api/waiting/${secondStation.code}`]);
  });

  it("ignora a resposta atrasada da estação anterior", async () => {
    const { result, rerender } = renderHook(({ station }) => useDepartures(station, lisbon), {
      initialProps: { station: marquesDePombal },
    });
    await advance(100);
    rerender({ station: secondStation });

    await advance(LATENCY_MS - 100);

    expect(result.current).toMatchObject({ loading: true, groups: [] });
  });

  it("ao mudar de estação nunca devolve os tempos da anterior", async () => {
    fetchMock.mockImplementation(async () => Response.json(marquesDePombalWaiting));
    const renders: { code: string; groups: number; updatedAt: Date | null }[] = [];
    const { result, rerender } = renderHook(({ station }) => {
      const departures = useDepartures(station, lisbon);
      // Num efeito, para guardar só o que chega ao ecrã: os desenhos que o React descarta não contam.
      useLayoutEffect(() => {
        renders.push({ code: station.code, groups: departures.groups.length, updatedAt: departures.updatedAt });
      });
      return departures;
    }, { initialProps: { station: marquesDePombal } });
    await advance(LATENCY_MS);
    expect(result.current.groups.length).toBeGreaterThan(0);

    fetchMock.mockImplementation(() => new Promise<Response>(() => {}));
    rerender({ station: secondStation });

    const rendersOfNewStation = renders.filter(({ code }) => code === secondStation.code);
    expect(rendersOfNewStation.every(({ groups, updatedAt }) => groups === 0 && updatedAt === null)).toBe(true);
    expect(result.current.loading).toBe(true);
  });

  it("conta o primeiro intervalo a partir do pedido original e não reutiliza nada no polling", async () => {
    mountStation().unmount();
    await advance(4_000);
    mountStation();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await advance(REFRESH_MS - 4_000 - 1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await advance(REFRESH_MS);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("o botão faz sempre um pedido novo, que passa a ser o reutilizável", async () => {
    const { result } = mountStation();
    await advance(4_000);

    await act(async () => { void result.current.refresh(); });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenLastCalledWith("/api/waiting/MP", { cache: "no-store" });

    await advance(REUSE_MS - 1);
    mountStation();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("ao voltar à aplicação conta com a hora do pedido original e faz um pedido novo", async () => {
    mountStation().unmount();
    await advance(4_000);
    mountStation();

    await changeTabHidden(true);
    await advance(REFRESH_MS - 4_000 + 1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await changeTabHidden(false);

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("no Porto calcula as estimativas em cada página sem fazer pedidos", async () => {
    const [portoStation] = porto.stations;
    mountStation(portoStation, porto);
    await advance(1_000);
    const { result } = mountStation(portoStation, porto);

    expect(result.current).toMatchObject({ loading: false, estimatedFallback: true });
    expect(result.current.updatedAt).toEqual(new Date(testStart + 1_000));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("a renderização no servidor não faz nem guarda pedidos", async () => {
    function StationTimes() {
      return <output>{String(useDepartures(marquesDePombal, lisbon).loading)}</output>;
    }

    expect(renderToString(<StationTimes />)).toBe("<output>true</output>");
    expect(fetchMock).not.toHaveBeenCalled();
    mountStation();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("faz um só pedido com os efeitos repetidos do modo estrito", async () => {
    const { result } = renderHook(() => useDepartures(marquesDePombal, lisbon), { reactStrictMode: true });
    await advance(LATENCY_MS);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.current).toMatchObject({ loading: false, estimatedFallback: false });
  });
});

describe("circulação encerrada na estação", () => {
  it("fica sem estimativas, recupera no ciclo seguinte e volta a estimar numa falha posterior", async () => {
    fetchMock.mockImplementation(async () => Response.json({ resposta: [], isClosed: true }));
    const { result } = await renderDepartures();
    expect(result.current).toMatchObject({ isClosed: true, estimatedFallback: false, groups: [] });
    expect(result.current.updatedAt).not.toBeNull();

    fetchMock.mockImplementation(async () => Response.json(marquesDePombalWaiting));
    await advance(REFRESH_MS);
    expect(result.current.isClosed).toBe(false);

    fetchMock.mockImplementation(async () => Response.json({}, { status: 503 }));
    await advance(REFRESH_MS);
    expect(result.current).toMatchObject({ isClosed: false, estimatedFallback: true });
    expect(result.current.groups).not.toHaveLength(0);
  });
});
