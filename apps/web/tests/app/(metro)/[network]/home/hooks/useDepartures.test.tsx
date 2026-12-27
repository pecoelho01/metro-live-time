// @vitest-environment jsdom

import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useDepartures } from "@/app/(metro)/[network]/home/hooks/useDepartures";
import { getNetworkById } from "@/app/lib/metro/config";
import { setTabHidden } from "../../../../../helpers/tab-visibility";

const REFRESH_MS = 10_000;
const lisbon = getNetworkById("lisbon");
const porto = getNetworkById("porto");
const secondStation = lisbon.stations[1];
const fetchMock = vi.fn<typeof fetch>(async () => Response.json({ resposta: [] }));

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
