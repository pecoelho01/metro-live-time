import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockHttpsTransport } from "../../../helpers/https-transport";

const VALID_STATUS = { resposta: { azul: " Ok", tipo_msg_az: "0" }, codigo: "200" };
const UPSTREAM_ERRORS = [
  [503, { description: "segredo do fornecedor" }],
  [401, { message: "segredo do fornecedor" }],
  [500, { error: "segredo do fornecedor" }],
] as const;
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
    transport = mockHttpsTransport();
  });

  afterEach(() => {
    vi.restoreAllMocks();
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

  it("devolve a resposta válida tal como chega, com o cache público", async () => {
    transport.bodies.push(JSON.stringify(VALID_STATUS));

    const response = await requestStatus();

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toContain("s-maxage=15");
    await expect(response.json()).resolves.toEqual(VALID_STATUS);
  });
});
