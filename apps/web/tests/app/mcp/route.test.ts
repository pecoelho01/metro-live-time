import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/mcp/route";
import { cachedInterruptionSummary } from "@/server/features/interruptions/interruptions.service";
import { lineStatusService } from "@/server/features/line-status/line-status.service";
import { stationsService } from "@/server/features/stations/stations.service";

vi.mock("@/server/features/stations/stations.service", () => ({
  stationsService: { getDepartures: vi.fn() },
}));
vi.mock("@/server/features/line-status/line-status.service", () => ({
  lineStatusService: { getStatus: vi.fn() },
}));
vi.mock("@/server/features/interruptions/interruptions.service", () => ({
  cachedInterruptionSummary: { getSummary: vi.fn() },
}));

const MODERN_VERSION = "2026-07-28";
const getDepartures = vi.mocked(stationsService.getDepartures);
let nextClient = 0;

interface RpcRequestOptions {
  headers?: Record<string, string>;
  clientIp?: string;
}

function nextClientIp() {
  nextClient += 1;
  return `10.0.0.${nextClient}`;
}

function mcpRequest(body: BodyInit, { headers = {}, clientIp = nextClientIp() }: RpcRequestOptions = {}) {
  return new Request("http://localhost/mcp", {
    method: "POST",
    headers: {
      accept: "application/json, text/event-stream",
      "content-type": "application/json",
      "x-test-ip": clientIp,
      ...headers,
    },
    body,
    // Exigido pelo Node quando o corpo é um stream.
    ...(body instanceof ReadableStream ? { duplex: "half" } : {}),
  });
}

/** O servidor pode responder com JSON ou com um evento SSE. */
async function readMessage(response: Response) {
  const text = await response.text();
  if (!response.headers.get("content-type")?.includes("text/event-stream")) return JSON.parse(text);

  const data = text.split("\n").find((line) => line.startsWith("data: "));
  return JSON.parse(data?.slice("data: ".length) ?? "null");
}

async function call(method: string, params: object = {}, options?: RpcRequestOptions) {
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method, params });
  return readMessage(await POST(mcpRequest(body, options)));
}

function toolCallMessage(id: number, name: string, toolArguments: object) {
  return { jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: toolArguments } };
}

function callTool(name: string, toolArguments: object) {
  return call("tools/call", { name, arguments: toolArguments });
}

beforeEach(() => {
  vi.stubEnv("VERCEL", "");
  vi.stubEnv("RATE_LIMIT_TRUSTED_IP_HEADER", "x-test-ip");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("POST /mcp", () => {
  it("responde ao initialize de 2025 sem anunciar alterações às tools", async () => {
    const message = await call("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "teste", version: "1.0.0" },
    });

    expect(message.result.serverInfo).toEqual({ name: "metrolivetime", version: "1.0.0" });
    expect(message.result.capabilities).toEqual({ tools: { listChanged: false } });
  });

  it("lista as três tools só de leitura com os schemas", async () => {
    const { result } = await call("tools/list");

    expect(result.tools.map((tool: { name: string }) => tool.name)).toEqual([
      "search_stations",
      "get_station_times",
      "get_line_stats",
    ]);
    for (const tool of result.tools) {
      expect(tool.inputSchema.type).toBe("object");
      expect(tool.outputSchema.type).toBe("object");
      expect(tool.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false, idempotentHint: true });
    }
    expect(result.tools[0].annotations.openWorldHint).toBe(false);
    expect(result.tools[1].description).toContain("Num transbordo, não apresentes comboios que partem antes");
  });

  it("executa uma tool e repete o resultado em texto", async () => {
    const { result } = await callTool("search_stations", { query: "Baixa Chiado" });

    expect(result.structuredContent.stations[0].code).toBe("BC");
    expect(JSON.parse(result.content[0].text)).toEqual(result.structuredContent);
  });

  it("executa uma tool com o protocolo 2026-07-28", async () => {
    const params = {
      name: "search_stations",
      arguments: { query: "Trindade" },
      _meta: {
        "io.modelcontextprotocol/protocolVersion": MODERN_VERSION,
        "io.modelcontextprotocol/clientInfo": { name: "teste", version: "1.0.0" },
        "io.modelcontextprotocol/clientCapabilities": {},
      },
    };
    const headers = {
      "MCP-Protocol-Version": MODERN_VERSION,
      "Mcp-Method": "tools/call",
      "Mcp-Name": "search_stations",
    };

    const { result } = await call("tools/call", params, { headers });

    expect(result.structuredContent.stations[0].name).toBe("Trindade");
  });

  it("devolve os tempos de uma estação com o formato do contrato", async () => {
    getDepartures.mockResolvedValue({ resposta: [{ stop_id: "MP", destino: "43", tempoChegada1: 60 }] });

    const { result } = await callTool("get_station_times", { station: "MP" });

    expect(result.isError).toBeUndefined();
    expect(result.structuredContent.station).toEqual({ code: "MP", name: "Marquês de Pombal", network: "lisboa" });
  });

  it("devolve só a linha pedida e null no histórico em falha", async () => {
    vi.mocked(lineStatusService.getStatus).mockResolvedValue({ resposta: { azul: " Ok", verde: " Ok" } });
    vi.mocked(cachedInterruptionSummary.getSummary).mockRejectedValue(new Error("indisponível"));

    const { result } = await callTool("get_line_stats", { line: "Azul" });

    expect(result.isError).toBeUndefined();
    expect(result.structuredContent).toMatchObject({
      network: "lisboa",
      lines: [{ line: "Azul", status: "Operacional", interruptions: null }],
      warnings: ["Não foi possível obter o histórico de interrupções."],
    });
  });

  it("aceita a notificação que conclui a ligação de um cliente de 2025", async () => {
    const body = JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" });

    const response = await POST(mcpRequest(body, { headers: { "MCP-Protocol-Version": "2025-06-18" } }));

    expect(response.status).toBe(202);
    expect(await response.text()).toBe("");
  });

  it("aceita um corpo com exatamente 32 KiB", async () => {
    const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }).padEnd(32_768);

    expect((await POST(mcpRequest(body))).status).toBe(200);
  });

  it("rejeita argumentos inválidos sem executar a tool", async () => {
    const { result } = await callTool("get_station_times", { station: "   " });

    expect(result.isError).toBe(true);
    expect(getDepartures).not.toHaveBeenCalled();
  });

  it("devolve a mensagem dos erros da tool", async () => {
    const { result } = await callTool("get_station_times", { station: "Aeroporto" });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toContain("Há várias estações");
  });

  it("não expõe detalhes de um erro inesperado", async () => {
    getDepartures.mockResolvedValue({
      get resposta(): never {
        throw new Error("segredo-do-fornecedor");
      },
    });

    const { result } = await callTool("get_station_times", { station: "MP" });

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toBe("Não foi possível concluir o pedido. Tenta novamente mais tarde.");
  });

  it("responde 413 a um corpo demasiado grande sem Content-Length", async () => {
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(" ".repeat(32_769)));
        controller.close();
      },
    });
    const request = mcpRequest(body);

    expect(request.headers.has("content-length")).toBe(false);
    const response = await POST(request);

    expect(response.status).toBe(413);
    expect(await response.json()).toEqual({
      error: "request_too_large",
      message: "O corpo do pedido é demasiado grande.",
    });
  });

  it.each([
    [
      "várias chamadas",
      [
        toolCallMessage(1, "get_station_times", { station: "MP" }),
        toolCallMessage(2, "get_station_times", { station: "BC" }),
        toolCallMessage(3, "get_line_stats", {}),
      ],
    ],
    [
      "uma chamada e o seu cancelamento",
      [
        toolCallMessage(1, "get_station_times", { station: "MP" }),
        { jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 1 } },
      ],
    ],
  ])("recusa um batch com %s sem chamar nenhum service", async (_label, batch) => {
    const response = await POST(mcpRequest(JSON.stringify(batch)));

    expect(response.status).toBe(400);
    expect((await response.json()).error).toBe("invalid_request");
    expect(getDepartures).not.toHaveBeenCalled();
    expect(lineStatusService.getStatus).not.toHaveBeenCalled();
  });

  it("responde 400 a JSON inválido", async () => {
    const response = await POST(mcpRequest("{"));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: "invalid_request",
      message: "O corpo do pedido não contém JSON válido.",
    });
  });

  it("limita cada cliente a 120 pedidos por minuto", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} });
    const clientIp = nextClientIp();
    for (let requestNumber = 1; requestNumber <= 120; requestNumber += 1) {
      expect((await POST(mcpRequest(body, { clientIp }))).status).toBe(200);
    }

    const limited = await POST(mcpRequest(body, { clientIp }));

    expect(limited.status).toBe(429);
    expect(limited.headers.get("Retry-After")).toBe("60");
    expect((await limited.json()).error).toBe("mcp_rate_limited");
    expect((await POST(mcpRequest(body))).status).toBe(200);

    vi.setSystemTime(Date.now() + 59_999);
    expect((await POST(mcpRequest(body, { clientIp }))).status).toBe(429);
    vi.setSystemTime(Date.now() + 1);
    expect((await POST(mcpRequest(body, { clientIp }))).status).toBe(200);
  });
});
