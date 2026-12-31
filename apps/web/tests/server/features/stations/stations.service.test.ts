import { describe, expect, it, vi } from "vitest";
import type { StationsGateway } from "@/server/features/stations/stations.gateway";
import { StationsService } from "@/server/features/stations/stations.service";

describe("serviço de partidas", () => {
  it("limita o snapshot e o fallback para cumprir o contrato web", async () => {
    const requests: Array<{ stationCode: string; timeout?: number }> = [];
    const gateway: Pick<StationsGateway, "fetchWaitingTimes"> = {
      async fetchWaitingTimes(stationCode, timeout) {
        requests.push({ stationCode, timeout });

        if (stationCode === "ALL") {
          throw new Error("snapshot indisponível");
        }

        return { resposta: [{ stop_id: stationCode, tempoChegada1: 90 }] };
      },
    };
    const service = new StationsService(gateway);

    await expect(service.getDepartures("ap")).resolves.toEqual({
      resposta: [{ stop_id: "AP", tempoChegada1: 90 }],
    });
    expect(requests).toEqual([
      { stationCode: "ALL", timeout: 4_000 },
      { stationCode: "AP", timeout: 4_000 },
    ]);
  });

  it("pede só a estação quando a resposta de toda a rede é inválida", async () => {
    const stationResponse = { resposta: [{ stop_id: "AP", tempoChegada1: 90 }] };
    const { service } = createService({ resposta: "Serviço encerrado" }, stationResponse);

    await expect(service.getDepartures("AP")).resolves.toEqual(stationResponse);
  });

  it("com a circulação encerrada faz um só pedido e não pede a estação", async () => {
    const fetchWaitingTimes = vi.fn<StationsGateway["fetchWaitingTimes"]>()
      .mockResolvedValue({ resposta: "Circulação encerrada", codigo: "200" });
    const service = new StationsService({ fetchWaitingTimes });

    await expect(service.getDepartures("AP")).resolves.toEqual({ resposta: [], isClosed: true });
    await expect(service.getDepartures("ALL")).resolves.toEqual({ resposta: [], isClosed: true });
    expect(fetchWaitingTimes.mock.calls).toEqual([["ALL", 4_000]]);
  });

  it("indica o encerramento vindo da estação quando a rede falha", async () => {
    const { service } = createService({}, { resposta: "Circulação encerrada" });

    await expect(service.getDepartures("AP")).resolves.toEqual({ resposta: [], isClosed: true });
  });

  it("não fecha a rede com a frase de uma estação quando há registos de outras", async () => {
    const networkResponse = { resposta: [{ stop_id: "MP", tempoChegada1: 90 }] };
    const { service } = createService(networkResponse, { resposta: "Circulação encerrada" });

    await expect(service.getDepartures("AP")).rejects.toMatchObject({
      status: 502,
      payload: { error: "invalid_metro_response" },
    });
  });

  it("devolve um registo sem tempo, como fora do horário", async () => {
    const response = { resposta: [{ stop_id: "AP", tempoChegada1: "--" }], codigo: "200" };
    const { service } = createService(response, response);

    await expect(service.getDepartures("AP")).resolves.toEqual(response);
  });

  it.each([{}, { resposta: "Serviço encerrado" }, { resposta: [null] }])(
    "falha com 502 quando as duas respostas são %j",
    async (response) => {
      const { service } = createService(response, response);

      await expect(service.getDepartures("AP")).rejects.toMatchObject({
        status: 502,
        payload: { error: "invalid_metro_response" },
      });
    },
  );

  it("não guarda em cache uma resposta inválida de toda a rede", async () => {
    const fetchWaitingTimes = vi.fn<StationsGateway["fetchWaitingTimes"]>()
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({ resposta: [] });
    const service = new StationsService({ fetchWaitingTimes });

    await expect(service.getDepartures("ALL")).rejects.toMatchObject({ status: 502 });
    await expect(service.getDepartures("ALL")).resolves.toEqual({ resposta: [] });
    await expect(service.getDepartures("ALL")).resolves.toEqual({ resposta: [] });
    expect(fetchWaitingTimes).toHaveBeenCalledTimes(2);
  });
});

function createService(networkResponse: unknown, stationResponse: unknown) {
  const gateway: Pick<StationsGateway, "fetchWaitingTimes"> = {
    async fetchWaitingTimes(stationCode) {
      return stationCode === "ALL" ? networkResponse : stationResponse;
    },
  };
  return { service: new StationsService(gateway) };
}
