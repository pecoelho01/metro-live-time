import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LineStatusGateway } from "@/server/features/line-status/line-status.gateway";
import { LineStatusService } from "@/server/features/line-status/line-status.service";
import { createHttpError } from "@/server/http";

const VALID_STATUS = { resposta: { azul: "Ok" }, codigo: "200" };
const ALTERNATIVE_STATUS = { resposta: { verde: " Ok" }, codigo: "200" };
const COOLDOWN_MS = 60_000;
const CACHE_MS = 15_000;
const PRIMARY_FAILURES = [
  ["um timeout", () => Promise.reject(createHttpError("segredo do fornecedor", 504))],
  ["um erro HTTP", () => Promise.reject(createHttpError("segredo do fornecedor", 502, undefined, 503))],
  ["uma resposta que não é JSON", () => Promise.reject(createHttpError("segredo do fornecedor", 502))],
  ["um formato inválido", () => Promise.resolve({ resposta: "segredo do fornecedor" })],
] as const;

function createService() {
  const fetchStatus = vi.fn<() => Promise<unknown>>();
  const fetchAlternativeStatus = vi.fn<() => Promise<unknown>>();
  fetchAlternativeStatus.mockRejectedValue(createHttpError("Alternativa indisponível.", 503));
  const gateway = { fetchStatus, fetchAlternativeStatus };
  return { service: new LineStatusService(gateway as unknown as LineStatusGateway), ...gateway };
}

describe("serviço do estado das linhas", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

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

  it("aceita uma resposta parcial e guarda-a em cache durante 15 s, sem usar a alternativa", async () => {
    const { service, fetchStatus, fetchAlternativeStatus } = createService();
    fetchStatus.mockResolvedValue(VALID_STATUS);

    await expect(service.getStatus()).resolves.toEqual(VALID_STATUS);
    await vi.advanceTimersByTimeAsync(CACHE_MS - 1);
    await expect(service.getStatus()).resolves.toEqual(VALID_STATUS);
    expect(fetchStatus).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(1);
    await service.getStatus();
    expect(fetchStatus).toHaveBeenCalledTimes(2);
    expect(fetchAlternativeStatus).not.toHaveBeenCalled();
  });

  it("partilha um único pedido entre chamadas simultâneas", async () => {
    const { service, fetchStatus, fetchAlternativeStatus } = createService();
    fetchStatus.mockRejectedValue(createHttpError("Falha.", 502));
    fetchAlternativeStatus.mockResolvedValue(ALTERNATIVE_STATUS);

    await Promise.all([service.getStatus(), service.getStatus()]);

    expect(fetchStatus).toHaveBeenCalledTimes(1);
    expect(fetchAlternativeStatus).toHaveBeenCalledTimes(1);
  });

  it.each(PRIMARY_FAILURES)("usa a alternativa depois de %s, sem registar dados do fornecedor", async (_description, fail) => {
    const { service, fetchStatus, fetchAlternativeStatus } = createService();
    fetchStatus.mockImplementation(fail);
    fetchAlternativeStatus.mockResolvedValue(ALTERNATIVE_STATUS);

    await expect(service.getStatus()).resolves.toEqual(ALTERNATIVE_STATUS);

    expect(console.warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain("segredo");
  });

  it("durante 60 s tenta primeiro a alternativa e depois volta à principal", async () => {
    const { service, fetchStatus, fetchAlternativeStatus } = createService();
    fetchStatus.mockRejectedValueOnce(createHttpError("Falha.", 502)).mockResolvedValue(VALID_STATUS);
    fetchAlternativeStatus.mockResolvedValue(ALTERNATIVE_STATUS);
    await service.getStatus();

    await vi.advanceTimersByTimeAsync(COOLDOWN_MS - 1);
    await expect(service.getStatus()).resolves.toEqual(ALTERNATIVE_STATUS);
    expect(fetchStatus).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(CACHE_MS);
    await expect(service.getStatus()).resolves.toEqual(VALID_STATUS);
    expect(fetchStatus).toHaveBeenCalledTimes(2);
    expect(fetchAlternativeStatus).toHaveBeenCalledTimes(2);
  });

  it("no período de espera recorre à principal se a alternativa falhar, e o sucesso termina-o", async () => {
    const { service, fetchStatus, fetchAlternativeStatus } = createService();
    fetchStatus.mockRejectedValueOnce(createHttpError("Falha.", 502)).mockResolvedValue(VALID_STATUS);
    fetchAlternativeStatus.mockResolvedValueOnce(ALTERNATIVE_STATUS);
    await service.getStatus();

    await vi.advanceTimersByTimeAsync(CACHE_MS);
    await expect(service.getStatus()).resolves.toEqual(VALID_STATUS);
    await vi.advanceTimersByTimeAsync(CACHE_MS);
    await expect(service.getStatus()).resolves.toEqual(VALID_STATUS);

    expect(fetchStatus).toHaveBeenCalledTimes(3);
    expect(fetchAlternativeStatus).toHaveBeenCalledTimes(2);
  });

  it("indica a fonte do resultado em cache, mesmo com o período de espera ativo", async () => {
    const { service, fetchStatus, fetchAlternativeStatus } = createService();
    fetchStatus.mockRejectedValueOnce(createHttpError("Falha.", 502)).mockResolvedValue(VALID_STATUS);
    fetchAlternativeStatus.mockResolvedValueOnce(ALTERNATIVE_STATUS);
    const fromAlternative = { status: ALTERNATIVE_STATUS, source: "alternativa" };

    await expect(service.getStatusWithSource()).resolves.toEqual(fromAlternative);
    await expect(service.getStatusWithSource()).resolves.toEqual(fromAlternative);
    await expect(service.getStatus()).resolves.toEqual(ALTERNATIVE_STATUS);
    expect(fetchAlternativeStatus).toHaveBeenCalledTimes(1);

    // A alternativa volta a falhar: a principal responde ainda dentro dos 60 s.
    await vi.advanceTimersByTimeAsync(CACHE_MS);
    await expect(service.getStatusWithSource()).resolves.toEqual({ status: VALID_STATUS, source: "principal" });
  });

  it("com as duas fontes em baixo devolve o erro da principal, também no período de espera", async () => {
    const { service, fetchStatus, fetchAlternativeStatus } = createService();
    fetchStatus.mockRejectedValue(createHttpError("Tempo esgotado.", 504));

    await expect(service.getStatus()).rejects.toMatchObject({ status: 504 });
    await expect(service.getStatus()).rejects.toMatchObject({ status: 504 });

    expect(fetchStatus).toHaveBeenCalledTimes(2);
    expect(fetchAlternativeStatus).toHaveBeenCalledTimes(2);
  });
});
