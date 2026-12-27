// @vitest-environment jsdom

import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useLiveNetworkMap } from "@/app/(metro)/[network]/mapa/hooks/useLiveNetworkMap";
import { getNetworkById } from "@/app/lib/metro/config";
import type { NetworkId, Station } from "@/app/lib/metro/types";
import { setTabHidden } from "../../../../../helpers/tab-visibility";

const REFRESH_MS = 10_000;
const FOLLOWED_TRAIN_ID = "Amarela|toward-start|OD|1A";
const EMPTY_PAYLOAD = { resposta: [] };
const fetchMock = vi.fn(async () => Response.json(EMPTY_PAYLOAD));

async function advance(milliseconds: number) {
  await act(() => vi.advanceTimersByTimeAsync(milliseconds));
}

async function changeTabHidden(isHidden: boolean) {
  await act(async () => setTabHidden(isHidden));
}

async function renderMap(networkId: NetworkId) {
  const network = getNetworkById(networkId);
  const view = renderHook(() => useLiveNetworkMap(network, "", ""));
  await advance(0);
  return view;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  setTabHidden(false);
  fetchMock.mockClear();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("mapa em tempo real ao voltar à aplicação", () => {
  it("pede logo os comboios depois de uma ausência longa e só repete um intervalo depois", async () => {
    await renderMap("lisbon");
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

  it("não faz um pedido extra depois de uma ausência curta", async () => {
    await renderMap("lisbon");
    await changeTabHidden(true);
    await advance(4_000);
    await changeTabHidden(false);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("não faz pedidos depois de sair da página", async () => {
    const { unmount } = await renderMap("lisbon");
    unmount();
    await changeTabHidden(true);
    await advance(REFRESH_MS * 2);
    await changeTabHidden(false);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("no Porto nunca faz pedidos", async () => {
    await renderMap("porto");
    await changeTabHidden(true);
    await advance(REFRESH_MS * 2);
    await changeTabHidden(false);
    await advance(REFRESH_MS);

    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("comboio indicado no endereço", () => {
  function followedTrainPayload(seconds: number) {
    return { resposta: [{ stop_id: "MP", linha: "Amarela", destino: "OD", comboio: "1A", tempoChegada1: seconds }] };
  }

  function respondWith(payload: unknown) {
    fetchMock.mockImplementation(async () => Response.json(payload));
  }

  function lisbonStation(code: string): Station {
    const station = getNetworkById("lisbon").stations.find((candidate) => candidate.code === code);
    if (!station) throw new Error(`Estação ${code} em falta`);
    return station;
  }

  async function renderFollowedTrain() {
    const network = getNetworkById("lisbon");
    const view = renderHook(
      ({ trainId }) => useLiveNetworkMap(network, trainId, "MP"),
      { initialProps: { trainId: FOLLOWED_TRAIN_ID } },
    );
    await advance(0);
    return view;
  }

  beforeEach(() => respondWith(followedTrainPayload(60)));

  afterEach(() => respondWith(EMPTY_PAYLOAD));

  it("é selecionado ao abrir e os detalhes acompanham-no", async () => {
    const { result } = await renderFollowedTrain();
    expect(result.current.selectedTrain).toMatchObject({ id: FOLLOWED_TRAIN_ID, seconds: 60 });
    expect(result.current.lineFilter).toBe("Amarela");

    respondWith(followedTrainPayload(50));
    await advance(REFRESH_MS);

    expect(result.current.selectedTrain).toMatchObject({ id: FOLLOWED_TRAIN_ID, seconds: 50 });
  });

  it("não volta a abrir nem a repor o filtro depois de fechado", async () => {
    const { result } = await renderFollowedTrain();
    act(() => result.current.clearSelection());
    act(() => result.current.selectLine("all"));

    await advance(REFRESH_MS);
    await changeTabHidden(true);
    await advance(REFRESH_MS * 1.5);
    await changeTabHidden(false);

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(result.current.selectedTrain).toBeNull();
    expect(result.current.lineFilter).toBe("all");
  });

  it("mudar o filtro com os detalhes abertos mantém o filtro e continua a acompanhar o comboio", async () => {
    const { result } = await renderFollowedTrain();
    act(() => result.current.selectLine("all"));

    respondWith(followedTrainPayload(50));
    await advance(REFRESH_MS);

    expect(result.current.lineFilter).toBe("all");
    expect(result.current.selectedTrain).toMatchObject({ id: FOLLOWED_TRAIN_ID, seconds: 50 });
  });

  it("é selecionado quando só aparece numa atualização posterior", async () => {
    respondWith(EMPTY_PAYLOAD);
    const { result } = await renderFollowedTrain();
    expect(result.current.selectedTrain).toBeNull();

    respondWith(followedTrainPayload(60));
    await advance(REFRESH_MS);

    expect(result.current.selectedTrain?.id).toBe(FOLLOWED_TRAIN_ID);
  });

  it("não substitui uma estação escolhida antes de o comboio aparecer", async () => {
    respondWith(EMPTY_PAYLOAD);
    const { result } = await renderFollowedTrain();
    act(() => result.current.selectStation(lisbonStation("AM")));

    respondWith(followedTrainPayload(60));
    await advance(REFRESH_MS);

    expect(result.current.selectedStation?.code).toBe("AM");
    expect(result.current.selectedTrain).toBeNull();
    expect(result.current.lineFilter).toBe("all");
  });

  it("um novo comboio no endereço fecha a estação aberta", async () => {
    const { result, rerender } = await renderFollowedTrain();
    rerender({ trainId: "" });
    await advance(0);
    act(() => result.current.selectStation(lisbonStation("AM")));

    rerender({ trainId: FOLLOWED_TRAIN_ID });
    await advance(0);

    expect(result.current.selectedTrain?.id).toBe(FOLLOWED_TRAIN_ID);
    expect(result.current.selectedStation).toBeNull();
  });
});
