/** @vitest-environment jsdom */

import { act, cleanup, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NetworkStatusProvider, useNetworkStatus } from "@/app/(metro)/[network]/ui/NetworkStatusProvider";
import { getNetworkById } from "@/app/lib/metro/config";
import type { NetworkConfig } from "@/app/lib/metro/types";

const STATUS_REFRESH_MS = 30_000;
const STATUS_TIMEOUT_MS = 10_000;
const navigation = vi.hoisted(() => ({ segment: null as string | null }));
const fetchMock = vi.fn<typeof fetch>();
const lisbon = getNetworkById("lisbon");
const porto = getNetworkById("porto");

vi.mock("next/navigation", () => ({ useSelectedLayoutSegment: () => navigation.segment }));

function statusResponse(greenLineStatus: string) {
  return Response.json({ resposta: { azul: "Ok", amarela: "Ok", verde: greenLineStatus, vermelha: "Ok" } });
}

async function renderStatus(network: NetworkConfig, initialSegment: string | null) {
  navigation.segment = initialSegment;
  function wrapper({ children }: { children: ReactNode }) {
    return <NetworkStatusProvider network={network}>{children}</NetworkStatusProvider>;
  }
  const { result, rerender } = renderHook(() => useNetworkStatus(), { wrapper });
  await advanceTime(0);

  async function goTo(segment: string | null) {
    navigation.segment = segment;
    rerender();
    await advanceTime(0);
  }

  return { result, goTo };
}

function advanceTime(milliseconds: number) {
  return act(() => vi.advanceTimersByTimeAsync(milliseconds));
}

function greenLineStatus(lines: { line: string; value: string }[]) {
  return lines.find(({ line }) => line === "Verde")?.value;
}

describe("NetworkStatusProvider", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    fetchMock.mockReset();
    fetchMock.mockImplementation(async () => statusResponse("Ok"));
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it.each([null, "estacoes", "linhas", "mapa"])("pede o estado ao entrar e a cada 30 s no segmento %s", async (segment) => {
    const { result } = await renderStatus(lisbon, segment);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(greenLineStatus(result.current.lines)).toBe("Ok");

    await advanceTime(2 * STATUS_REFRESH_MS);

    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it.each(["viagem", "sobre", "definicoes"])("não faz pedidos no segmento %s", async (segment) => {
    await renderStatus(lisbon, segment);

    await advanceTime(2 * STATUS_REFRESH_MS);

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("não repete o pedido ao mudar entre páginas que mostram o estado", async () => {
    const { goTo } = await renderStatus(lisbon, null);

    await goTo("estacoes");
    await goTo("linhas");
    await goTo(null);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("pede o estado logo ao chegar de uma página que não o mostra", async () => {
    const { result, goTo } = await renderStatus(lisbon, "sobre");

    await goTo("linhas");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(greenLineStatus(result.current.lines)).toBe("Ok");
  });

  it("mantém o estado numa visita curta a outra página e atualiza-o ao voltar", async () => {
    const { result, goTo } = await renderStatus(lisbon, "linhas");
    await goTo("sobre");
    await advanceTime(STATUS_REFRESH_MS - 1);
    expect(greenLineStatus(result.current.lines)).toBe("Ok");

    fetchMock.mockImplementation(async () => statusResponse("Circulação interrompida"));
    await goTo("linhas");

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(greenLineStatus(result.current.lines)).toBe("Circulação interrompida");

    // O temporizador que descartava o estado foi cancelado ao voltar.
    await advanceTime(1);
    expect(result.current.lines).toHaveLength(4);
  });

  it("descarta o estado e o erro depois de 30 s noutra página", async () => {
    const { result, goTo } = await renderStatus(lisbon, "linhas");
    fetchMock.mockRejectedValue(new Error("Sem rede"));
    await advanceTime(STATUS_REFRESH_MS);
    expect(result.current.error).toBe(true);
    expect(result.current.lines).toHaveLength(4);

    await goTo("sobre");
    await advanceTime(STATUS_REFRESH_MS);

    expect(result.current).toMatchObject({ lines: [], loading: true, error: false });
  });

  it.each([
    ["uma resposta", (resolve: (response: Response) => void) => resolve(statusResponse("Ok"))],
    ["um erro", (_resolve: unknown, reject: (error: Error) => void) => reject(new Error("Sem rede"))],
  ])("ignora %s que só chega depois de o estado ser descartado", async (_description, settleRequest) => {
    let settle = () => {};
    fetchMock.mockImplementation(() => new Promise<Response>((resolve, reject) => {
      settle = () => settleRequest(resolve, reject);
    }));
    const { result, goTo } = await renderStatus(lisbon, "linhas");
    await goTo("sobre");
    await advanceTime(STATUS_REFRESH_MS);

    settle();
    await advanceTime(0);

    expect(result.current).toMatchObject({ lines: [], loading: true, error: false });
  });

  it("mantém o último estado e o erro até uma atualização voltar a funcionar", async () => {
    const { result } = await renderStatus(lisbon, "linhas");
    fetchMock.mockRejectedValue(new Error("Sem rede"));
    await advanceTime(STATUS_REFRESH_MS);
    expect(result.current).toMatchObject({ error: true, loading: false });
    expect(greenLineStatus(result.current.lines)).toBe("Ok");

    let settle: (response: Response) => void = () => {};
    fetchMock.mockImplementation(() => new Promise<Response>((resolve) => { settle = resolve; }));
    await advanceTime(STATUS_REFRESH_MS);
    expect(result.current.error).toBe(true);

    settle(statusResponse("Circulação interrompida"));
    await advanceTime(0);

    expect(result.current.error).toBe(false);
    expect(greenLineStatus(result.current.lines)).toBe("Circulação interrompida");
  });

  it("trata uma resposta 200 inválida como erro e mantém o último estado", async () => {
    const { result } = await renderStatus(lisbon, "linhas");
    fetchMock.mockImplementation(async () => Response.json({ resposta: "Serviço indisponível" }));

    await advanceTime(STATUS_REFRESH_MS);

    expect(result.current).toMatchObject({ error: true, loading: false });
    expect(greenLineStatus(result.current.lines)).toBe("Ok");
  });

  it("ignora a falha de um pedido antigo quando um mais recente já funcionou", async () => {
    const { result } = await renderStatus(lisbon, "linhas");
    let failOldRequest = () => {};
    fetchMock.mockImplementationOnce(() => new Promise<Response>((_resolve, reject) => {
      failOldRequest = () => reject(new Error("Sem rede"));
    }));
    await advanceTime(STATUS_REFRESH_MS);
    await act(() => result.current.refresh());

    failOldRequest();
    await advanceTime(0);

    expect(result.current.error).toBe(false);
  });

  it("passa a erro um pedido que continua sem resposta ao fim de 10 s", async () => {
    fetchMock.mockImplementation((_input, init) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("Pedido cancelado")));
    }));
    const { result } = await renderStatus(lisbon, "mapa");

    await advanceTime(STATUS_TIMEOUT_MS - 1);
    expect(result.current).toMatchObject({ loading: true, error: false });
    await advanceTime(1);

    expect(result.current).toMatchObject({ lines: [], loading: false, error: true });
  });

  it("cancela também a leitura de uma resposta que não acaba de chegar", async () => {
    fetchMock.mockImplementation(async (_input, init) => {
      const response = Response.json({});
      vi.spyOn(response, "json").mockImplementation(() => new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("Pedido cancelado")));
      }));
      return response;
    });
    const { result } = await renderStatus(lisbon, "mapa");

    await advanceTime(STATUS_TIMEOUT_MS - 1);
    expect(result.current).toMatchObject({ loading: true, error: false });
    await advanceTime(1);

    expect(result.current).toMatchObject({ loading: false, error: true });
  });

  it("não faz pedidos no Porto nem descarta o estado estimado", async () => {
    const { result, goTo } = await renderStatus(porto, "linhas");

    await goTo("sobre");
    await advanceTime(2 * STATUS_REFRESH_MS);
    await goTo("linhas");

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.current.loading).toBe(false);
    expect(result.current.lines).toHaveLength(porto.statusLines.length);
  });
});
