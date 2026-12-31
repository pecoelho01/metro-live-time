import { afterEach, describe, expect, it, vi } from "vitest";
import type { ServiceStatusPayload } from "@/app/lib/service-status.types";
import { ServiceStatusService } from "@/server/features/service-status/service-status.service";

const PAYLOAD: ServiceStatusPayload = { status: "no_data", checkedAt: null, services: [], incidents: [] };

describe("leitura do estado dos serviços", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("partilha o pedido em curso e guarda a resposta durante 30 segundos", async () => {
    vi.useFakeTimers();
    const loadStatus = vi.fn().mockResolvedValue(PAYLOAD);
    const service = new ServiceStatusService(loadStatus);

    await Promise.all([service.getStatus(), service.getStatus()]);
    vi.advanceTimersByTime(29_999);
    await service.getStatus();
    expect(loadStatus).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1);
    await service.getStatus();
    expect(loadStatus).toHaveBeenCalledTimes(2);
  });

  it("não guarda erros", async () => {
    const loadStatus = vi.fn().mockRejectedValueOnce(new Error("falhou")).mockResolvedValue(PAYLOAD);
    const service = new ServiceStatusService(loadStatus);

    await expect(service.getStatus()).rejects.toThrow("falhou");
    await expect(service.getStatus()).resolves.toBe(PAYLOAD);
  });
});
