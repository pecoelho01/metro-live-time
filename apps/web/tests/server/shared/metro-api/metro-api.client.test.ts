import https from "node:https";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHttpError, fetchJson } from "@/server/http";
import { MetroApiClient } from "@/server/shared/metro-api/metro-api.client";

vi.mock("@/server/http", async (importOriginal) => {
  const originalModule = await importOriginal<typeof import("@/server/http")>();

  return { ...originalModule, fetchJson: vi.fn() };
});

const fetchJsonMock = vi.mocked(fetchJson);
const originalMetroApiToken = process.env.METRO_API_TOKEN;
const originalMetroConsumerKey = process.env.METRO_CONSUMER_KEY;
const originalMetroConsumerSecret = process.env.METRO_CONSUMER_SECRET;

describe("cliente da API do Metro", () => {
  beforeEach(() => {
    fetchJsonMock.mockReset();
    delete process.env.METRO_API_TOKEN;
    process.env.METRO_CONSUMER_KEY = "consumer-key";
    process.env.METRO_CONSUMER_SECRET = "consumer-secret";
  });

  afterEach(() => {
    vi.useRealTimers();
    restoreEnvironmentVariable("METRO_API_TOKEN", originalMetroApiToken);
    restoreEnvironmentVariable("METRO_CONSUMER_KEY", originalMetroConsumerKey);
    restoreEnvironmentVariable("METRO_CONSUMER_SECRET", originalMetroConsumerSecret);
  });

  it.each([null, {}, { error: "segredo do fornecedor" }])(
    "trata o token %j como resposta inválida, sem a expor",
    async (tokenResponse) => {
      fetchJsonMock.mockResolvedValueOnce(tokenResponse);

      await expect(new MetroApiClient().get("tempoEspera/Estacao/OD")).rejects.toMatchObject({
        status: 502,
        payload: { error: "invalid_metro_response" },
      });
      expect(fetchJsonMock).toHaveBeenCalledTimes(1);
    },
  );

  it.each([{}, "", "  "])("recusa o access_token %j e volta a pedir o token", async (accessToken) => {
    fetchJsonMock
      .mockResolvedValueOnce({ access_token: accessToken })
      .mockResolvedValueOnce({ access_token: "access-token" })
      .mockResolvedValueOnce({ resposta: [] });
    const client = new MetroApiClient();

    await expect(client.get("tempoEspera/Estacao/OD")).rejects.toMatchObject({
      status: 502,
      payload: { error: "invalid_metro_response" },
    });
    await expect(client.get("tempoEspera/Estacao/OD")).resolves.toEqual({ resposta: [] });
    expect(fetchJsonMock).toHaveBeenCalledTimes(3);
  });

  it.each([
    ["abc", 3_600],
    [0, 3_600],
    [-60, 3_600],
    [undefined, 3_600],
    ["120", 120],
  ])("com expires_in %j, renova o token ao fim de %i segundos", async (expiresIn, lifetimeSeconds) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    fetchJsonMock.mockImplementation(async (url) => (
      String(url).endsWith("/token") ? { access_token: "access-token", expires_in: expiresIn } : { resposta: [] }
    ));
    const client = new MetroApiClient();
    function tokenRequestCount() {
      return fetchJsonMock.mock.calls.filter(([url]) => String(url).endsWith("/token")).length;
    }
    // O cliente renova o token 30 s antes de este expirar.
    const renewalAt = Date.now() + (lifetimeSeconds - 30) * 1_000;
    await client.get("tempoEspera/Estacao/OD");

    vi.setSystemTime(renewalAt - 1);
    await client.get("tempoEspera/Estacao/OD");
    expect(tokenRequestCount()).toBe(1);

    vi.setSystemTime(renewalAt);
    await client.get("tempoEspera/Estacao/OD");
    expect(tokenRequestCount()).toBe(2);
  });

  it("não expõe o conteúdo de um erro HTTP do token", async () => {
    fetchJsonMock.mockRejectedValueOnce(
      createHttpError("segredo do fornecedor", 502, { error: "invalid_client" }, 401),
    );

    const error = await new MetroApiClient().get("tempoEspera/Estacao/OD").catch((thrownError: unknown) => thrownError);

    expect(error).toMatchObject({ status: 502, upstreamStatus: 401, payload: undefined });
    expect(String(error)).not.toContain("segredo");
  });

  it("mantém o 504 quando o pedido do token excede o tempo limite", async () => {
    fetchJsonMock.mockRejectedValueOnce(createHttpError("O pedido à fonte externa excedeu o tempo limite.", 504));

    await expect(new MetroApiClient().get("tempoEspera/Estacao/OD"))
      .rejects.toMatchObject({ status: 504, upstreamStatus: undefined });
  });

  it("mantém a validação TLS por defeito nos pedidos à API do Metro", async () => {
    fetchJsonMock
      .mockResolvedValueOnce({ access_token: "access-token", expires_in: 3_600 })
      .mockResolvedValueOnce({ resposta: [] });
    const client = new MetroApiClient();

    await expect(client.get("tempoEspera/Estacao/OD")).resolves.toEqual({ resposta: [] });

    const tokenOptions = fetchJsonMock.mock.calls[0]?.[1];
    const waitingOptions = fetchJsonMock.mock.calls[1]?.[1];
    expect(tokenOptions?.agent).toBeUndefined();
    expect(waitingOptions?.agent).toBeUndefined();
    expect(https.globalAgent.options.rejectUnauthorized).not.toBe(false);
  });
});

function restoreEnvironmentVariable(name: string, value: string | undefined) {
  if (value === undefined) {
    delete process.env[name];
    return;
  }

  process.env[name] = value;
}
