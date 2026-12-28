import { createMcpHandler } from "@modelcontextprotocol/server";
import { createMcpServer } from "@/server/features/mcp/mcp.server";
import {
  createHttpError,
  errorResponse,
  jsonResponse,
  readHttpError,
  requestJsonRecord,
} from "@/server/http";
import {
  consumeRequestLimit,
  rateLimitedResponse,
  requestClientIdentifier,
} from "@/server/request-rate-limit";

export const runtime = "nodejs";
// Acima do pior caso dos fornecedores (cerca de 10 s); evita que um pedido preso ocupe a função.
export const maxDuration = 30;

const MAXIMUM_REQUEST_BYTES = 32_768;
const MAXIMUM_REQUESTS_PER_WINDOW = 120;
const RATE_LIMIT_WINDOW_MS = 60_000;

const mcpHandler = createMcpHandler(() => createMcpServer());

// Sem validação de Origin nem CORS: os dados são públicos, só de leitura e não há cookies a proteger.
export async function POST(request: Request): Promise<Response> {
  try {
    const rateLimit = consumeRequestLimit(
      "mcp",
      requestClientIdentifier(request),
      MAXIMUM_REQUESTS_PER_WINDOW,
      RATE_LIMIT_WINDOW_MS,
    );
    if (!rateLimit.allowed) {
      const message = "Demasiados pedidos. Tenta novamente dentro de instantes.";
      return rateLimitedResponse(rateLimit.retryAfter, "mcp_rate_limited", message);
    }

    // Só se aceita uma mensagem por pedido: um batch contaria uma vez no limite e podia executar até 100 tools.
    let parsedBody: Record<string, unknown>;
    try {
      parsedBody = await requestJsonRecord(request, { maximumBytes: MAXIMUM_REQUEST_BYTES });
    } catch (error) {
      return requestBodyErrorResponse(error);
    }

    return await mcpHandler.fetch(request, { parsedBody });
  } catch {
    const message = "Não foi possível processar o pedido.";
    return errorResponse(createHttpError(message, 500, { error: "mcp_error", message }));
  }
}

/** As mensagens de 400 e 413 são da própria leitura do corpo; qualquer outro erro continua genérico. */
function requestBodyErrorResponse(error: unknown): Response {
  const { status, message } = readHttpError(error);
  if (status !== 400 && status !== 413) throw error;

  const code = status === 413 ? "request_too_large" : "invalid_request";
  return jsonResponse({ error: code, message }, { status });
}
