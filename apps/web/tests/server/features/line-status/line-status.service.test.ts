import { describe, expect, it, vi } from "vitest";
import { LineStatusService } from "@/server/features/line-status/line-status.service";

const VALID_STATUS = { resposta: { azul: "Ok" }, codigo: "200" };

function createService() {
  const fetchStatus = vi.fn<() => Promise<unknown>>();
  return { service: new LineStatusService({ fetchStatus }), fetchStatus };
}

describe("serviço do estado das linhas", () => {
  it.each([
    ["sem campos", {}],
    ["com texto em resposta", { resposta: "Serviço indisponível" }],
    ["sem nenhuma linha com estado", { resposta: { azul: "" } }],
  ])("recusa uma resposta %s, sem a guardar em cache", async (_description, response) => {
    const { service, fetchStatus } = createService();
    fetchStatus.mockResolvedValueOnce(response).mockResolvedValueOnce(VALID_STATUS);

    await expect(service.getStatus()).rejects.toMatchObject({
      status: 502,
      payload: { error: "invalid_metro_response" },
    });
    await expect(service.getStatus()).resolves.toEqual(VALID_STATUS);
    expect(fetchStatus).toHaveBeenCalledTimes(2);
  });

  it("aceita uma resposta parcial e guarda-a em cache", async () => {
    const { service, fetchStatus } = createService();
    fetchStatus.mockResolvedValue(VALID_STATUS);

    await expect(service.getStatus()).resolves.toEqual(VALID_STATUS);
    await expect(service.getStatus()).resolves.toEqual(VALID_STATUS);
    expect(fetchStatus).toHaveBeenCalledTimes(1);
  });
});
