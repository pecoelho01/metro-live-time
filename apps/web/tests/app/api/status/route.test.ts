import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockHttpsTransport } from "../../../helpers/https-transport";

const VALID_STATUS = { resposta: { azul: " Ok", tipo_msg_az: "0" }, codigo: "200" };
const UPSTREAM_ERRORS = [
  [503, { description: "segredo do fornecedor" }],
  [401, { message: "segredo do fornecedor" }],
  [500, { error: "segredo do fornecedor" }],
] as const;
const METRO_TOKEN = "token-secreto";
const ALTERNATIVE_STATUS = { resposta: { azul: " Ok", azul_curta: "normal" }, codigo: "200" };
const PUBLIC_UPSTREAM_ERROR = { error: "upstream_error", message: "A fonte externa respondeu com um erro." };

let transport: ReturnType<typeof mockHttpsTransport>;

/** Cada teste importa a rota de novo, para começar sem a cache do serviço partilhado. */
async function requestStatus() {
  const { GET } = await import("@/app/api/status/route");
  return GET();
}

describe("Route Handler do estado das linhas", () => {
  beforeEach(() => {
    vi.resetModules();
    // Sem credenciais, a fonte alternativa falha antes de fazer pedidos.
    vi.stubEnv("METRO_API_TOKEN", "");
    vi.stubEnv("METRO_CONSUMER_KEY", "");
    vi.stubEnv("METRO_CONSUMER_SECRET", "");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    transport = mockHttpsTransport();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it.each([
    ["HTML", "<html>", "invalid_upstream_response"],
    ["um corpo vazio", "", "invalid_upstream_response"],
    ["JSON sem estados", '{"resposta":{}}', "invalid_metro_response"],
  ])("responde 502 sem cache a %s e volta a consultar o Metro", async (_description, body, errorCode) => {
    transport.bodies.push(body, JSON.stringify(VALID_STATUS));

    const failedResponse = await requestStatus();

    expect(failedResponse.status).toBe(502);
    expect(failedResponse.headers.get("Cache-Control")).toBe("no-store");
    const failedBody = await failedResponse.text();
    expect(JSON.parse(failedBody)).toMatchObject({ error: errorCode });
    expect(failedBody).not.toContain("<html>");

    const recoveredResponse = await requestStatus();

    expect(recoveredResponse.status).toBe(200);
    await expect(recoveredResponse.json()).resolves.toEqual(VALID_STATUS);
    expect(transport.request).toHaveBeenCalledTimes(2);
  });

  it.each(UPSTREAM_ERRORS)("responde 502 a um %i do Metro sem expor a resposta", async (status, body) => {
    transport.bodies.push({ status, body: JSON.stringify(body) });

    const response = await requestStatus();

    expect(response.status).toBe(502);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual(PUBLIC_UPSTREAM_ERROR);
  });

  it("responde com a fonte alternativa quando a principal falha, sem expor o token nem o erro", async () => {
    vi.stubEnv("METRO_API_TOKEN", METRO_TOKEN);
    transport.bodies.push({ status: 500, body: "segredo do fornecedor" }, JSON.stringify(ALTERNATIVE_STATUS));

    const response = await requestStatus();

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toContain("s-maxage=15");
    await expect(response.json()).resolves.toEqual({ resposta: { azul: " Ok" }, codigo: "200" });
    const logs = JSON.stringify(vi.mocked(console.warn).mock.calls);
    expect(logs).not.toContain(METRO_TOKEN);
    expect(logs).not.toContain("segredo");
  });

  it("com as duas fontes em baixo, não expõe o token nem as respostas", async () => {
    vi.stubEnv("METRO_API_TOKEN", METRO_TOKEN);
    const failure = { status: 500, body: "segredo do fornecedor" };
    transport.bodies.push(failure, failure);

    const response = await requestStatus();

    expect(response.status).toBe(502);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual(PUBLIC_UPSTREAM_ERROR);
    const logs = JSON.stringify(vi.mocked(console.warn).mock.calls);
    expect(console.warn).toHaveBeenCalledTimes(2);
    expect(logs).not.toContain(METRO_TOKEN);
    expect(logs).not.toContain("segredo");
  });

  it("devolve a resposta válida tal como chega, com o cache público", async () => {
    transport.bodies.push(JSON.stringify(VALID_STATUS));

    const response = await requestStatus();

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toContain("s-maxage=15");
    await expect(response.json()).resolves.toEqual(VALID_STATUS);
  });
});
