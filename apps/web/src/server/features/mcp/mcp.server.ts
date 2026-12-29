import { McpServer } from "@modelcontextprotocol/server";
import {
  getLineStatsInputSchema,
  getLineStatsOutputSchema,
  getStationTimesInputSchema,
  getStationTimesOutputSchema,
  searchStationsInputSchema,
  searchStationsOutputSchema,
} from "@/server/features/mcp/mcp.schemas";
import { McpToolError, mcpService, type McpService } from "@/server/features/mcp/mcp.service";

const SERVER_INFO = { name: "metrolivetime", version: "1.0.0" };
const READ_ONLY_ANNOTATIONS = { readOnlyHint: true, destructiveHint: false, idempotentHint: true };
const UNEXPECTED_ERROR_MESSAGE = "Não foi possível concluir o pedido. Tenta novamente mais tarde.";

export function createMcpServer(service: McpService = mcpService): McpServer {
  // Sem `listChanged`, os clientes não precisam de manter um stream aberto à espera de alterações.
  const server = new McpServer(SERVER_INFO, { capabilities: { tools: { listChanged: false } } });

  server.registerTool("search_stations", {
    title: "Pesquisar estações",
    description: "Pesquisa estações dos metros de Lisboa e do Porto por nome, parte do nome ou código.",
    inputSchema: searchStationsInputSchema,
    outputSchema: searchStationsOutputSchema,
    annotations: { ...READ_ONLY_ANNOTATIONS, openWorldHint: false },
  }, (input) => runTool(() => service.searchStations(input)));

  server.registerTool("get_station_times", {
    title: "Tempos de uma estação",
    description:
      "Próximos metros de uma estação, por direção. source \"live\" são tempos reais e \"estimated\" são "
      + "estimativas, que nunca devem ser apresentadas como tempo real. Apresenta sempre os warnings. "
      + "Com um nome parcial, usa primeiro search_stations. As esperas contam a partir de checkedAt. Num "
      + "transbordo, não apresentes comboios que partem antes de a pessoa chegar à estação; se nenhum dos "
      + "três servir, diz que não há previsão.",
    inputSchema: getStationTimesInputSchema,
    outputSchema: getStationTimesOutputSchema,
    annotations: READ_ONLY_ANNOTATIONS,
  }, (input) => runTool(() => service.getStationTimes(input)));

  server.registerTool("get_line_stats", {
    title: "Estado e interrupções das linhas",
    description:
      "Estado atual e número de interrupções nas últimas 24 horas, 7 e 30 dias, só disponíveis para Lisboa. "
      + "null significa sem dados, não zero. Apresenta sempre os warnings.",
    inputSchema: getLineStatsInputSchema,
    outputSchema: getLineStatsOutputSchema,
    annotations: READ_ONLY_ANNOTATIONS,
  }, (input) => runTool(() => service.getLineStats(input)));

  return server;
}

async function runTool<Output extends object>(operation: () => Output | Promise<Output>) {
  try {
    const structuredContent = await operation();
    return { structuredContent, content: [textContent(JSON.stringify(structuredContent))] };
  } catch (error) {
    const message = error instanceof McpToolError ? error.message : UNEXPECTED_ERROR_MESSAGE;
    return { isError: true, content: [textContent(message)] };
  }
}

function textContent(text: string) {
  return { type: "text" as const, text };
}
