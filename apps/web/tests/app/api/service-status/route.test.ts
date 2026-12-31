import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockHttpsTransport } from "../../../helpers/https-transport";

const EMPTY_SUMMARY = JSON.stringify({ today: "2026-01-15", latest: [], days: [], incidents: [] });

let transport: ReturnType<typeof mockHttpsTransport>;

/** Cada teste importa a rota de novo, para começar sem a cache do serviço partilhado. */
async function requestServiceStatus() {
  const { GET } = await import("@/app/api/service-status/route");
  return GET();
}

describe("Route Handler do estado das fontes", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("SUPABASE_URL", "https://projeto.supabase.co");
    vi.stubEnv("SUPABASE_SECRET_KEY", "chave");
    vi.spyOn(console, "error").mockImplementation(() => {});
    transport = mockHttpsTransport();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("lê só o histórico e responde com cache público curto", async () => {
    transport.bodies.push(EMPTY_SUMMARY);

    const response = await requestServiceStatus();

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("public, max-age=60, s-maxage=60, stale-while-revalidate=60");
    const body = await response.json();
    expect(body.services).toHaveLength(3);
    expect(transport.request.mock.calls.map(([url]) => String(url)))
      .toEqual(["https://projeto.supabase.co/rest/v1/rpc/get_service_status_summary"]);
  });

  it.each([
    ["o Supabase falha", "https://projeto.supabase.co"],
    ["falta a configuração", ""],
  ])("responde 503 sem cache nem detalhes internos quando %s", async (_description, url) => {
    vi.stubEnv("SUPABASE_URL", url);
    transport.bodies.push({ status: 500, body: '{"message":"projeto.supabase.co"}' });

    const response = await requestServiceStatus();

    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({
      error: "service_status_unavailable",
      message: "O histórico do estado dos serviços está temporariamente indisponível.",
    });
  });
});
