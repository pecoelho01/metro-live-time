import { afterEach, describe, expect, it, vi } from "vitest";
import { requestWaitingTimes } from "@/app/(metro)/[network]/lib/waiting-requests";

const ALAMEDA_RECORD = { stop_id: "AM", tempoChegada1: 20 };
const MARQUES_RECORD = { stop_id: "MP", tempoChegada1: 50 };
const NETWORK_PAYLOAD = { resposta: [ALAMEDA_RECORD, MARQUES_RECORD] };

function stubResponses(responses: Record<string, () => Response | Promise<Response>>) {
  const fetchMock = vi.fn(async (url: string) => responses[url]());
  vi.stubGlobal("fetch", fetchMock);
  return function requestedUrls() {
    return fetchMock.mock.calls.map(([url]) => url);
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("pedidos de tempos de espera", () => {
  it("com uma só estação pede apenas essa estação", async () => {
    const requestedUrls = stubResponses({ "/api/waiting/AM": () => Response.json({ resposta: [ALAMEDA_RECORD] }) });

    const loadStationPayload = requestWaitingTimes(["AM", "AM"], new AbortController().signal);

    await expect(loadStationPayload("AM")).resolves.toEqual({ resposta: [ALAMEDA_RECORD] });
    expect(requestedUrls()).toEqual(["/api/waiting/AM"]);
  });

  it("com várias estações faz um pedido e dá a cada uma só os seus registos", async () => {
    const requestedUrls = stubResponses({ "/api/waiting/ALL": () => Response.json(NETWORK_PAYLOAD) });

    const loadStationPayload = requestWaitingTimes(["AM", "MP"], new AbortController().signal);

    await expect(loadStationPayload("AM")).resolves.toEqual({ resposta: [ALAMEDA_RECORD] });
    await expect(loadStationPayload("MP")).resolves.toEqual({ resposta: [MARQUES_RECORD] });
    expect(requestedUrls()).toEqual(["/api/waiting/ALL"]);
  });

  it("uma estação ausente fica sem dados e não provoca mais pedidos", async () => {
    const requestedUrls = stubResponses({ "/api/waiting/ALL": () => Response.json(NETWORK_PAYLOAD) });

    const loadStationPayload = requestWaitingTimes(["AM", "SA"], new AbortController().signal);

    await expect(loadStationPayload("SA")).resolves.toBeNull();
    await expect(loadStationPayload("AM")).resolves.toEqual({ resposta: [ALAMEDA_RECORD] });
    expect(requestedUrls()).toEqual(["/api/waiting/ALL"]);
  });

  it("com a circulação encerrada, todas as estações recebem o aviso num só pedido", async () => {
    const closed = { resposta: [], isClosed: true };
    const requestedUrls = stubResponses({ "/api/waiting/ALL": () => Response.json(closed) });

    const loadStationPayload = requestWaitingTimes(["AM", "MP"], new AbortController().signal);

    await expect(loadStationPayload("AM")).resolves.toEqual(closed);
    await expect(loadStationPayload("MP")).resolves.toEqual(closed);
    expect(requestedUrls()).toEqual(["/api/waiting/ALL"]);
  });

  it.each([
    ["falha de rede", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["erro HTTP", () => Response.json({ error: "indisponível" }, { status: 503 })],
    ["JSON inválido", () => new Response("<html>")],
    ["resposta sem registos", () => Response.json({ resposta: "erro" })],
  ])("pede cada estação quando o pedido da rede falha (%s)", async (_reason, respondToNetworkRequest) => {
    const requestedUrls = stubResponses({
      "/api/waiting/ALL": respondToNetworkRequest,
      "/api/waiting/AM": () => Response.json({ resposta: [ALAMEDA_RECORD] }),
      "/api/waiting/MP": () => Response.json({ resposta: [MARQUES_RECORD] }),
    });

    const loadStationPayload = requestWaitingTimes(["AM", "MP"], new AbortController().signal);
    const payloads = await Promise.all([loadStationPayload("AM"), loadStationPayload("MP")]);

    expect(payloads).toEqual([{ resposta: [ALAMEDA_RECORD] }, { resposta: [MARQUES_RECORD] }]);
    expect(requestedUrls()).toEqual(["/api/waiting/ALL", "/api/waiting/AM", "/api/waiting/MP"]);
  });

  it("não pede cada estação quando o pedido foi cancelado", async () => {
    const controller = new AbortController();
    const requestedUrls = stubResponses({
      "/api/waiting/ALL": () => {
        controller.abort();
        return Promise.reject(controller.signal.reason);
      },
    });

    const loadStationPayload = requestWaitingTimes(["AM", "MP"], controller.signal);

    await expect(loadStationPayload("AM")).rejects.toMatchObject({ name: "AbortError" });
    expect(requestedUrls()).toEqual(["/api/waiting/ALL"]);
  });
});
