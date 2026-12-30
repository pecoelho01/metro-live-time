import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  fetchServiceStatusSummary,
  recordServiceMeasurements,
} from "@/server/features/service-status/service-status.gateway";
import type { HttpError } from "@/server/http";

const ENVIRONMENT = {
  NODE_ENV: "test",
  SUPABASE_URL: "https://projeto.supabase.co",
  SUPABASE_SECRET_KEY: "chave",
} as const;
const UNAVAILABLE = { status: 503, payload: { error: "service_status_unavailable" } };
const MEASUREMENT = { serviceId: "elevators", status: "outage", latencyMs: 12, errorType: "timeout" } as const;

function respondWith(status: number, text: string) {
  return vi.fn().mockResolvedValue({ status, ok: status < 300, text });
}

describe("RPCs do estado dos serviços", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("grava as medições com os nomes das colunas", async () => {
    const request = respondWith(200, "1");

    await expect(recordServiceMeasurements([MEASUREMENT], { environment: ENVIRONMENT, request })).resolves.toBe(1);

    const [url, options] = request.mock.calls[0];
    expect(url).toBe("https://projeto.supabase.co/rest/v1/rpc/record_service_status_checks");
    expect(JSON.parse(options.body)).toEqual({
      measurements: [{ service_id: "elevators", status: "outage", latency_ms: 12, error_type: "timeout" }],
    });
  });

  it("devolve o resumo tal como chega", async () => {
    const request = respondWith(200, '{"today":"2026-01-15"}');

    await expect(fetchServiceStatusSummary({ environment: ENVIRONMENT, request }))
      .resolves.toEqual({ today: "2026-01-15" });
  });

  it.each([
    ["erro de rede", vi.fn().mockRejectedValue(new Error("getaddrinfo ENOTFOUND projeto.supabase.co"))],
    ["um estado HTTP de erro", respondWith(500, '{"message":"projeto.supabase.co"}')],
    ["JSON inválido", respondWith(200, "<html>")],
  ])("devolve o mesmo erro público com %s", async (_description, request) => {
    const error = await fetchServiceStatusSummary({ environment: ENVIRONMENT, request })
      .then(() => null, (reason: HttpError) => reason);

    expect(error).toMatchObject(UNAVAILABLE);
    expect(JSON.stringify(error?.payload) + error?.message).not.toContain("supabase.co");
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain("supabase.co");
  });

  it("devolve o mesmo erro sem configuração", async () => {
    await expect(fetchServiceStatusSummary({ environment: { NODE_ENV: "test" } })).rejects.toMatchObject(UNAVAILABLE);
  });

  it("rejeita uma contagem não numérica", async () => {
    const request = respondWith(200, '"1"');

    await expect(recordServiceMeasurements([MEASUREMENT], { environment: ENVIRONMENT, request }))
      .rejects.toMatchObject(UNAVAILABLE);
  });
});
