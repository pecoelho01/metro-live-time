// @vitest-environment jsdom

import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useLiveNetworkMap } from "@/app/(metro)/[network]/mapa/hooks/useLiveNetworkMap";
import { getNetworkById } from "@/app/lib/metro/config";
import type { NetworkId } from "@/app/lib/metro/types";
import { setTabHidden } from "../../../../../helpers/tab-visibility";

const REFRESH_MS = 10_000;
const fetchMock = vi.fn(async () => Response.json({ resposta: [] }));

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
