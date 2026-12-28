import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockHttpsTransport } from "../../../../helpers/https-transport";

const VALID_WAITING = { resposta: [{ stop_id: "AP", tempoChegada1: 90 }], codigo: "200" };

let transport: ReturnType<typeof mockHttpsTransport>;

/** Cada teste importa a rota de novo, para começar sem a cache do serviço partilhado. */
async function requestStation(station: string) {
  const { GET } = await import("@/app/api/waiting/[station]/route");
  return GET(new Request("https://metrolivetime.pt/api/waiting"), { params: Promise.resolve({ station }) });
}

function requestedPaths() {
  return transport.request.mock.calls.map(([url]) => String(url).split("/tempoEspera/")[1]);
}

describe("Route Handler dos tempos de espera", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("METRO_API_TOKEN", "token-falso");
    transport = mockHttpsTransport();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it.each(["ZZ", "zz", "A", "todos"])("recusa a estação %s sem consultar o Metro", async (station) => {
    const response = await requestStation(station);

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "invalid_station" });
    expect(transport.request).not.toHaveBeenCalled();
  });

  // Uma estação pede primeiro toda a rede e, se essa resposta for inválida, pede só a estação.
  const stationRequests = {
    ALL: ["Estacao/todos"],
    AP: ["Estacao/todos", "Estacao/AP"],
  };

  it.each([
    ["ALL", "HTML", "<html>", "invalid_upstream_response"],
    ["ALL", "um corpo vazio", "", "invalid_upstream_response"],
    ["AP", "HTML", "<html>", "invalid_upstream_response"],
    ["AP", "um corpo vazio", "", "invalid_upstream_response"],
    ["ALL", "uma estação inválida", '{"resposta":"Estação inválida.","codigo":"404"}', "invalid_metro_response"],
    ["AP", "uma estação inválida", '{"resposta":"Estação inválida.","codigo":"404"}', "invalid_metro_response"],
  ] as const)(
    "para %s, responde 502 sem cache a %s e volta a consultar o Metro",
    async (station, _description, body, errorCode) => {
      const failedRequests = stationRequests[station];
      transport.bodies.push(...failedRequests.map(() => body), JSON.stringify(VALID_WAITING));

      const failedResponse = await requestStation(station);

      expect(failedResponse.status).toBe(502);
      expect(failedResponse.headers.get("Cache-Control")).toBe("no-store");
      const failedBody = await failedResponse.text();
      expect(JSON.parse(failedBody)).toMatchObject({ error: errorCode });
      expect(failedBody).not.toContain("<html>");

      const recoveredResponse = await requestStation(station);

      expect(recoveredResponse.status).toBe(200);
      await expect(recoveredResponse.json()).resolves.toEqual(VALID_WAITING);
      expect(requestedPaths()).toEqual([...failedRequests, "Estacao/todos"]);
    },
  );

  it("aceita uma estação em minúsculas e uma lista vazia", async () => {
    const emptyWaiting = JSON.stringify({ resposta: [], codigo: "200" });
    transport.bodies.push(emptyWaiting, emptyWaiting);

    const response = await requestStation("ap");

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toContain("s-maxage=5");
    await expect(response.json()).resolves.toEqual({ resposta: [], codigo: "200" });
  });
});
