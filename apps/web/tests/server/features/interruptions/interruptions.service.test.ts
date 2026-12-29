import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CachedInterruptionSummary,
  getInterruptionSummary,
  type InterruptionSummary,
} from "@/server/features/interruptions/interruptions.service";
import { readHttpError, type TextResponse } from "@/server/http";

const configuredEnvironment: NodeJS.ProcessEnv = {
  NODE_ENV: "test",
  SUPABASE_URL: "https://example.supabase.co/",
  SUPABASE_SECRET_KEY: "chave-de-teste",
};

function requestReturning(response: Partial<TextResponse>) {
  return vi.fn().mockResolvedValue({ status: 200, ok: true, text: "", ...response });
}

async function captureError(operation: Promise<unknown>) {
  try {
    await operation;
  } catch (error) {
    return readHttpError(error);
  }
  throw new Error("Era esperado um erro.");
}

describe("resumo de interrupções", () => {
  it("falha com 503 e payload missing_supabase_config sem configuração", async () => {
    const request = vi.fn();

    const error = await captureError(getInterruptionSummary({ environment: { NODE_ENV: "test" }, request }));

    expect(error.status).toBe(503);
    expect(error.payload).toEqual({ error: "missing_supabase_config" });
    expect(request).not.toHaveBeenCalled();
  });

  it("chama o RPC do resumo com POST", async () => {
    const request = requestReturning({ text: JSON.stringify([{}]) });

    await getInterruptionSummary({ environment: configuredEnvironment, request });

    expect(request).toHaveBeenCalledWith(
      "https://example.supabase.co/rest/v1/rpc/get_metro_interruption_summary",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("falha com 502 quando uma resposta com sucesso não tem JSON válido", async () => {
    const request = requestReturning({ text: "{" });

    const error = await captureError(
      getInterruptionSummary({ environment: configuredEnvironment, request }),
    );

    expect(error.status).toBe(502);
    expect(error.message).toBe("O Supabase devolveu uma resposta inválida.");
  });

  it.each([
    ["message", 401, JSON.stringify({ message: "Invalid API key" })],
    ["error", 500, JSON.stringify({ error: "segredo do fornecedor" })],
    ["HTML", 503, "<html>segredo</html>"],
  ])("responde 502 sem expor um erro HTTP do Supabase (%s)", async (_label, status, text) => {
    const request = requestReturning({ status, ok: false, text });

    const error = await captureError(
      getInterruptionSummary({ environment: configuredEnvironment, request }),
    );

    expect(error).toEqual({
      status: 502,
      upstreamStatus: status,
      message: "O histórico de interrupções está temporariamente indisponível.",
      payload: undefined,
    });
  });

  it.each([
    ["lista vazia", "[]"],
    ["corpo vazio", ""],
  ])("falha com 502 quando o resumo está vazio (%s)", async (_label, text) => {
    const request = requestReturning({ text });

    const error = await captureError(
      getInterruptionSummary({ environment: configuredEnvironment, request }),
    );

    expect(error.status).toBe(502);
    expect(error.message).toBe("O resumo de interrupções está vazio.");
  });

  it.each([
    ["lista", (row: unknown) => JSON.stringify([row])],
    ["objeto", (row: unknown) => JSON.stringify(row)],
  ])("mapeia o resumo recebido como %s", async (_label, serialize) => {
    const request = requestReturning({
      text: serialize({
        last_24_hours: 2,
        last_7_days: 5,
        last_30_days: 11,
        line_breakdown: { Azul: { last_24_hours: 1, last_7_days: 2, last_30_days: 3 } },
        updated_at: "2026-08-09T09:00:00Z",
      }),
    });

    const summary = await getInterruptionSummary({ environment: configuredEnvironment, request });

    expect(summary).toEqual({
      last24Hours: 2,
      last7Days: 5,
      last30Days: 11,
      lines: {
        Azul: { last24Hours: 1, last7Days: 2, last30Days: 3 },
        Amarela: { last24Hours: 0, last7Days: 0, last30Days: 0 },
        Verde: { last24Hours: 0, last7Days: 0, last30Days: 0 },
        Vermelha: { last24Hours: 0, last7Days: 0, last30Days: 0 },
      },
      updatedAt: "2026-08-09T09:00:00Z",
    });
  });
});

describe("cache do resumo de interrupções", () => {
  const summary: InterruptionSummary = {
    last24Hours: 1,
    last7Days: 2,
    last30Days: 3,
    lines: {},
    updatedAt: null,
  };

  afterEach(() => {
    vi.useRealTimers();
  });

  it("reutiliza o resumo durante 5 minutos e renova-o depois", async () => {
    vi.useFakeTimers();
    const loadSummary = vi.fn().mockResolvedValue(summary);
    const cache = new CachedInterruptionSummary(loadSummary);

    await cache.getSummary();
    vi.advanceTimersByTime(5 * 60_000 - 1);
    await expect(cache.getSummary()).resolves.toBe(summary);
    expect(loadSummary).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1);
    await cache.getSummary();
    expect(loadSummary).toHaveBeenCalledTimes(2);
  });

  it("partilha o pedido em curso", async () => {
    const loadSummary = vi.fn().mockResolvedValue(summary);
    const cache = new CachedInterruptionSummary(loadSummary);

    await Promise.all([cache.getSummary(), cache.getSummary()]);

    expect(loadSummary).toHaveBeenCalledTimes(1);
  });

  it("não guarda erros", async () => {
    const loadSummary = vi.fn()
      .mockRejectedValueOnce(new Error("indisponível"))
      .mockResolvedValue(summary);
    const cache = new CachedInterruptionSummary(loadSummary);

    await expect(cache.getSummary()).rejects.toThrow("indisponível");
    await expect(cache.getSummary()).resolves.toBe(summary);
    expect(loadSummary).toHaveBeenCalledTimes(2);
  });
});
