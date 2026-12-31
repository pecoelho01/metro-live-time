// @vitest-environment jsdom

import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useLiveNetworkMap } from "@/app/(metro)/[network]/mapa/hooks/useLiveNetworkMap";
import { getNetworkById } from "@/app/lib/metro/config";
import type { NetworkId, Station } from "@/app/lib/metro/types";
import { setTabHidden } from "../../../../../helpers/tab-visibility";

const REFRESH_MS = 10_000;
const FOLLOWED_TRAIN_LINK = "Amarela|toward-start|OD|1A";
const FOLLOWED_TRAIN_ID = "Amarela|1A";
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

function respondWith(payload: unknown) {
  fetchMock.mockImplementation(async () => Response.json(payload));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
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

  function lisbonStation(code: string): Station {
    const station = getNetworkById("lisbon").stations.find((candidate) => candidate.code === code);
    if (!station) throw new Error(`Estação ${code} em falta`);
    return station;
  }

  async function renderFollowedTrain() {
    const network = getNetworkById("lisbon");
    const view = renderHook(
      ({ trainId }) => useLiveNetworkMap(network, trainId, "MP"),
      { initialProps: { trainId: FOLLOWED_TRAIN_LINK } },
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

  it("a posição parte da previsão mais próxima, e não da estação da ligação", async () => {
    const seconds = { MP: 30, PI: 115, SA: 200, CP: 285, EC: 370 };
    respondWith({
      resposta: Object.entries(seconds).map(([stop_id, tempoChegada1]) => (
        { stop_id, linha: "Amarela", destino: "OD", comboio: "1A", tempoChegada1 }
      )),
    });
    const network = getNetworkById("lisbon");
    const { result } = renderHook(() => useLiveNetworkMap(network, FOLLOWED_TRAIN_LINK, "EC"));
    await advance(0);

    expect(result.current.selectedTrain?.stationCode).toBe("MP");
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

  it("um link para a viagem de regresso segue o mesmo veículo na viagem atual", async () => {
    const network = getNetworkById("lisbon");
    const { result } = renderHook(() => useLiveNetworkMap(network, "Amarela|toward-end|RA|1A", ""));
    await advance(0);

    expect(result.current.selectedTrain).toMatchObject({ id: FOLLOWED_TRAIN_ID, directionSign: -1 });
  });

  it("mantém a seleção quando o comboio inverte a marcha no terminal", async () => {
    respondWith({ resposta: [{ stop_id: "SR", linha: "Amarela", destino: "OD", comboio: "1A", tempoChegada1: 0 }] });
    const { result } = await renderFollowedTrain();

    respondWith({ resposta: [{ stop_id: "OD", linha: "Amarela", destino: "RA", comboio: "1A", tempoChegada1: 300 }] });
    await advance(REFRESH_MS * 12);
    expect(result.current.selectedTrain).toMatchObject({ id: FOLLOWED_TRAIN_ID, directionSign: -1 });
    await advance(REFRESH_MS);

    expect(result.current.selectedTrain).toMatchObject({ id: FOLLOWED_TRAIN_ID, directionSign: 1 });
  });

  it("não volta a abrir depois de fechar por falta de dados", async () => {
    const { result } = await renderFollowedTrain();
    respondWith(EMPTY_PAYLOAD);
    await advance(REFRESH_MS * 4);
    expect(result.current.selectedTrain).toBeNull();

    respondWith(followedTrainPayload(60));
    await advance(REFRESH_MS);

    expect(result.current.trains).toHaveLength(1);
    expect(result.current.selectedTrain).toBeNull();
  });

  it("um novo comboio no endereço fecha a estação aberta", async () => {
    const { result, rerender } = await renderFollowedTrain();
    rerender({ trainId: "" });
    await advance(0);
    act(() => result.current.selectStation(lisbonStation("AM")));

    rerender({ trainId: FOLLOWED_TRAIN_LINK });
    await advance(0);

    expect(result.current.selectedTrain?.id).toBe(FOLLOWED_TRAIN_ID);
    expect(result.current.selectedStation).toBeNull();
  });
});

describe("falhas do tempo real no mapa", () => {
  const TIMEOUT_MS = 9_000;
  const trainPayload = { resposta: [{ stop_id: "MP", linha: "Amarela", destino: "OD", comboio: "1A", tempoChegada1: 60 }] };

  /** Só termina quando o pedido é abortado, como uma ligação que não responde. */
  function respondNever() {
    fetchMock.mockImplementation((_url?: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("Abortado", "AbortError")));
    }));
  }

  afterEach(() => respondWith(EMPTY_PAYLOAD));

  it("antes de haver dados fica em erro e sem hora de atualização", async () => {
    fetchMock.mockImplementation(async () => Response.json({ error: "x" }, { status: 503 }));

    const { result } = await renderMap("lisbon");

    expect(result.current).toMatchObject({ error: true, loading: false, updatedAt: null, trains: [] });
  });

  it("depois de haver dados mantém os comboios e a hora, e recupera", async () => {
    respondWith(trainPayload);
    const { result } = await renderMap("lisbon");
    const firstUpdate = result.current.updatedAt;

    fetchMock.mockImplementation(async () => { throw new TypeError("Sem rede"); });
    await advance(REFRESH_MS);
    expect(result.current.error).toBe(true);
    expect(result.current.updatedAt).toBe(firstUpdate);
    expect(result.current.trains).toHaveLength(1);

    respondWith(trainPayload);
    await advance(REFRESH_MS);
    expect(result.current.error).toBe(false);
  });

  it.each([{}, { resposta: "indisponível" }, { resposta: [null] }])(
    "trata uma resposta 200 sem lista de tempos como falha (%j)",
    async (payload) => {
      respondWith(payload);

      const { result } = await renderMap("lisbon");

      expect(result.current).toMatchObject({ error: true, updatedAt: null });
    },
  );

  it("um pedido pendurado conta como falha ao fim do prazo", async () => {
    respondNever();
    const { result } = await renderMap("lisbon");

    await advance(TIMEOUT_MS - 1);
    expect(result.current).toMatchObject({ error: false, loading: true });
    await advance(1);
    expect(result.current).toMatchObject({ error: true, loading: false });
  });

  it("mudar de comboio seguido a meio de um pedido não conta como falha", async () => {
    respondNever();
    const network = getNetworkById("lisbon");
    const { result, rerender } = renderHook(
      ({ trainId }) => useLiveNetworkMap(network, trainId, ""),
      { initialProps: { trainId: "" } },
    );

    rerender({ trainId: FOLLOWED_TRAIN_LINK });
    await advance(0);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.current).toMatchObject({ error: false, loading: true });
  });

  it("ao sair da página aborta o pedido em curso", async () => {
    respondNever();
    const { unmount } = await renderMap("lisbon");
    const signal = vi.mocked<typeof fetch>(fetchMock).mock.calls[0]?.[1]?.signal;

    unmount();

    expect(signal?.aborted).toBe(true);
  });
});

describe("filtro, comboio perdido e aviso", () => {
  const onTheWay = { resposta: [{ stop_id: "MP", linha: "Amarela", destino: "OD", comboio: "1A", tempoChegada1: 60 }] };

  function station(code: string): Station {
    const found = getNetworkById("lisbon").stations.find((candidate) => candidate.code === code);
    if (!found) throw new Error(`Estação ${code} em falta`);
    return found;
  }

  async function renderLink(link: string, stationCode: string) {
    const network = getNetworkById("lisbon");
    const view = renderHook(() => useLiveNetworkMap(network, link, stationCode));
    await advance(0);
    return view;
  }

  beforeEach(() => respondWith(onTheWay));

  afterEach(() => respondWith(EMPTY_PAYLOAD));

  it("o filtro mantém o que pertence à linha e fecha o resto", async () => {
    const { result } = await renderLink("", "");
    act(() => result.current.selectStation(station("AL")));
    act(() => result.current.selectLine("Verde"));
    expect(result.current.selectedStation?.code).toBe("AL");
    act(() => result.current.selectLine("Azul"));
    expect(result.current.selectedStation).toBeNull();

    act(() => result.current.selectTrain(result.current.trains[0]));
    act(() => result.current.selectLine("Amarela"));
    expect(result.current.selectedTrain?.id).toBe(FOLLOWED_TRAIN_ID);
    act(() => result.current.selectLine("Azul"));
    expect(result.current.selectedTrain).toBeNull();
  });

  it("só o filtro escolhido pela pessoa pede para enquadrar, e volta a pedir ao repetir", async () => {
    const { result } = await renderLink(FOLLOWED_TRAIN_LINK, "MP");
    expect(result.current).toMatchObject({ lineFilter: "Amarela", lineToFrame: null });

    act(() => result.current.selectLine("Amarela"));
    const firstFrame = result.current.lineToFrame;
    act(() => result.current.selectLine("Amarela"));

    expect(firstFrame).toEqual({ line: "Amarela" });
    expect(result.current.lineToFrame).not.toBe(firstFrame);
  });

  it.each(["Azul|toward-start|RB|9Z", "formato-inválido"])(
    "avisa logo quando o comboio da ligação (%s) não existe e abre a estação",
    async (link) => {
      const { result } = await renderLink(link, "MP");

      expect(result.current.isTrainUnavailable).toBe(true);
      expect(result.current.selectedStation?.code).toBe("MP");
      act(() => result.current.dismissNotice());
      expect(result.current.isTrainUnavailable).toBe(false);
      expect(result.current.selectedStation?.code).toBe("MP");
    },
  );

  it("sem resposta válida nunca há aviso", async () => {
    fetchMock.mockImplementation(async () => { throw new TypeError("Sem rede"); });
    const { result } = await renderLink(FOLLOWED_TRAIN_LINK, "MP");

    expect(result.current).toMatchObject({ isTrainUnavailable: false, selectedStation: null });
  });

  it("o comboio da ligação que deixa de ter dados fecha com o aviso normal e não volta a abrir sozinho", async () => {
    const { result } = await renderLink(FOLLOWED_TRAIN_LINK, "MP");
    respondWith(EMPTY_PAYLOAD);
    await advance(REFRESH_MS * 3);
    expect(result.current.selectedTrain?.id).toBe(FOLLOWED_TRAIN_ID);

    await advance(REFRESH_MS);
    expect(result.current).toMatchObject({
      selectedTrain: null,
      selectedStation: null,
      hasLostTrain: true,
      isTrainUnavailable: false,
    });

    respondWith(onTheWay);
    await advance(REFRESH_MS);
    expect(result.current.trains).toHaveLength(1);
    expect(result.current.selectedTrain).toBeNull();
  });

  it("segue o comboio da ligação que só aparece numa resposta seguinte", async () => {
    respondWith(EMPTY_PAYLOAD);
    const { result } = await renderLink(FOLLOWED_TRAIN_LINK, "MP");
    expect(result.current.isTrainUnavailable).toBe(true);

    respondWith(onTheWay);
    await advance(REFRESH_MS);
    expect(result.current).toMatchObject({ isTrainUnavailable: false, selectedStation: null, lineFilter: "Amarela" });
    expect(result.current.selectedTrain?.id).toBe(FOLLOWED_TRAIN_ID);
  });
});

describe("comboio selecionado sem dados", () => {
  const LOST_NOTICE_MS = 10_000;
  const CLOCK_MS = 250;
  const TRAIN_PAYLOAD = { resposta: [{ stop_id: "MP", linha: "Amarela", destino: "OD", comboio: "1A", tempoChegada1: 60 }] };

  async function renderSelectedTrain() {
    respondWith(TRAIN_PAYLOAD);
    const view = await renderMap("lisbon");
    act(() => view.result.current.selectTrain(view.result.current.trains[0]));
    return view;
  }

  function fail() {
    fetchMock.mockImplementation(async () => { throw new TypeError("Sem rede"); });
  }

  afterEach(() => respondWith(EMPTY_PAYLOAD));

  it("continua selecionado se faltar uma vez e voltar", async () => {
    const { result } = await renderSelectedTrain();

    respondWith(EMPTY_PAYLOAD);
    await advance(REFRESH_MS);
    expect(result.current.selectedTrain).toMatchObject({ id: FOLLOWED_TRAIN_ID, missingSince: expect.any(Number) });

    respondWith(TRAIN_PAYLOAD);
    await advance(REFRESH_MS);
    expect(result.current.selectedTrain).toMatchObject({ id: FOLLOWED_TRAIN_ID, missingSince: null });
  });

  it("fecha os detalhes e avisa durante 10 s", async () => {
    const { result } = await renderSelectedTrain();

    respondWith(EMPTY_PAYLOAD);
    await advance(REFRESH_MS * 4);
    expect(result.current).toMatchObject({ selectedTrain: null, hasLostTrain: true });

    await advance(LOST_NOTICE_MS - CLOCK_MS);
    expect(result.current.hasLostTrain).toBe(true);
    await advance(CLOCK_MS);
    expect(result.current.hasLostTrain).toBe(false);
  });

  it.each([
    ["com menos movimento não desliza", true, null],
    ["sem a preferência de menos movimento desliza", false, "glide"],
  ])("%s", async (_behaviour, prefersReducedMotion, kind) => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: prefersReducedMotion && query === "(prefers-reduced-motion: reduce)",
    }));
    const { result } = await renderSelectedTrain();

    respondWith({ resposta: [{ ...TRAIN_PAYLOAD.resposta[0], tempoChegada1: 30 }] });
    await advance(REFRESH_MS);

    expect(result.current.selectedTrain?.correction?.kind ?? null).toBe(kind);
  });

  it("escolher uma estação retira logo o aviso de fecho", async () => {
    const { result } = await renderSelectedTrain();
    respondWith(EMPTY_PAYLOAD);
    await advance(REFRESH_MS * 4);
    expect(result.current.hasLostTrain).toBe(true);

    act(() => result.current.selectStation(getNetworkById("lisbon").stations[0]));

    expect(result.current.hasLostTrain).toBe(false);
  });

  it("não avisa se entretanto foi escolhida uma estação", async () => {
    const { result } = await renderSelectedTrain();
    respondWith(EMPTY_PAYLOAD);
    await advance(REFRESH_MS);
    act(() => result.current.selectStation(getNetworkById("lisbon").stations[0]));

    await advance(REFRESH_MS * 3);

    expect(result.current).toMatchObject({ trains: [], hasLostTrain: false });
  });

  it("sai do mapa após 2 min de falhas e não reabre ao recuperar", async () => {
    const { result } = await renderSelectedTrain();

    fail();
    await advance(REFRESH_MS * 11);
    expect(result.current.selectedTrain?.id).toBe(FOLLOWED_TRAIN_ID);
    await advance(REFRESH_MS);
    expect(result.current).toMatchObject({ trains: [], selectedTrain: null, hasLostTrain: false, error: true });

    respondWith(TRAIN_PAYLOAD);
    await advance(REFRESH_MS);
    expect(result.current.trains).toHaveLength(1);
    expect(result.current.selectedTrain).toBeNull();
  });

  it("com o separador escondido mais de 2 min, não fecha os detalhes antes de chegar a resposta", async () => {
    const { result } = await renderSelectedTrain();
    await changeTabHidden(true);
    await advance(REFRESH_MS * 15);

    const pendingResponses: ((response: Response) => void)[] = [];
    fetchMock.mockImplementation(() => new Promise<Response>((resolve) => pendingResponses.push(resolve)));
    await changeTabHidden(false);
    expect(result.current.selectedTrain?.id).toBe(FOLLOWED_TRAIN_ID);

    await act(async () => pendingResponses[0](Response.json(TRAIN_PAYLOAD)));
    await advance(0);
    expect(result.current.selectedTrain?.id).toBe(FOLLOWED_TRAIN_ID);
  });
});

describe("circulação encerrada no mapa", () => {
  const trainPayload = { resposta: [{ stop_id: "MP", linha: "Amarela", destino: "OD", comboio: "1A", tempoChegada1: 60 }] };

  afterEach(() => respondWith(EMPTY_PAYLOAD));

  it("retira logo os comboios, sem aviso de comboio perdido, e repõe-nos na resposta seguinte", async () => {
    respondWith(trainPayload);
    const { result } = await renderMap("lisbon");
    act(() => result.current.selectTrain(result.current.trains[0]));

    respondWith({ resposta: [], isClosed: true });
    await advance(REFRESH_MS);

    expect(result.current).toMatchObject({
      isClosed: true,
      error: false,
      trains: [],
      selectedTrain: null,
      hasLostTrain: false,
    });
    expect(result.current.updatedAt).not.toBeNull();

    respondWith(trainPayload);
    await advance(REFRESH_MS);

    expect(result.current.isClosed).toBe(false);
    expect(result.current.trains).toHaveLength(1);
  });

  it("substitui uma falha pelo encerramento", async () => {
    fetchMock.mockImplementation(async () => Response.json({ error: "upstream_error" }, { status: 503 }));
    const { result } = await renderMap("lisbon");
    expect(result.current).toMatchObject({ error: true, isClosed: false });

    respondWith({ resposta: [], isClosed: true });
    await advance(REFRESH_MS);

    expect(result.current).toMatchObject({ error: false, isClosed: true });
  });

  it("uma falha depois do encerramento deixa de dar o metro como encerrado", async () => {
    respondWith({ resposta: [], isClosed: true });
    const { result } = await renderMap("lisbon");
    expect(result.current.isClosed).toBe(true);

    fetchMock.mockImplementation(async () => Response.json({ error: "upstream_error" }, { status: 503 }));
    await advance(REFRESH_MS);

    expect(result.current).toMatchObject({ error: true, isClosed: false, waitingPayload: null });
  });
});
