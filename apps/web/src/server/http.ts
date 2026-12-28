import http from "node:http";
import https from "node:https";
import { isRecord } from "@/app/lib/records";

export interface ExternalRequestOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  timeout?: number;
  agent?: http.Agent;
}

export interface TextResponse {
  status: number;
  ok: boolean;
  text: string;
}

export interface HttpError extends Error {
  status: number;
  payload?: unknown;
  /** Status HTTP do fornecedor; só para uso no servidor. */
  upstreamStatus?: number;
}

export function requestText(url: string | URL, options: ExternalRequestOptions = {}): Promise<TextResponse> {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const transport = target.protocol === "https:" ? https : http;
    const body = options.body || null;
    const timeoutMilliseconds = options.timeout || 10_000;
    const request = transport.request(
      target,
      {
        method: options.method || "GET",
        agent: options.agent,
        headers: {
          ...(options.headers || {}),
          ...(body ? { "content-length": Buffer.byteLength(body) } : {}),
        },
      },
      (response) => {
        let text = "";
        response.setEncoding("utf8");
        response.on("data", (chunk: string) => {
          text += chunk;
        });
        response.on("end", () => {
          clearTimeout(absoluteTimeout);
          const status = response.statusCode || 0;
          resolve({ status, ok: status >= 200 && status < 300, text });
        });
        response.on("error", (error) => {
          clearTimeout(absoluteTimeout);
          reject(error);
        });
      },
    );

    const absoluteTimeout = setTimeout(() => {
      request.destroy(createHttpError("O pedido à fonte externa excedeu o tempo limite.", 504));
    }, timeoutMilliseconds);
    request.on("error", (error) => {
      clearTimeout(absoluteTimeout);
      reject(error);
    });
    if (body) request.write(body);
    request.end();
  });
}

export async function fetchJson<T = unknown>(
  url: string | URL,
  options: ExternalRequestOptions = {},
): Promise<T> {
  const response = await requestText(url, options);
  if (!response.ok) {
    throw createHttpError("A fonte externa respondeu com um erro.", 502, undefined, response.status);
  }

  const payload = parseJson(response.text);
  if (payload === undefined) {
    const message = "A fonte externa devolveu uma resposta inválida.";
    throw createHttpError(message, 502, { error: "invalid_upstream_response", message });
  }
  return payload as T;
}

/** Devolve `undefined`, que o JSON não representa, quando o texto está vazio ou não é JSON. */
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export function createHttpError(
  message: string,
  status = 500,
  payload?: unknown,
  upstreamStatus?: number,
): HttpError {
  return Object.assign(new Error(message), { status, payload, upstreamStatus });
}

export function asRecord(value: unknown): Record<string, unknown> | null {
  return isRecord(value) ? value : null;
}

export async function requestJsonRecord(
  request: Request,
  { maximumBytes }: { maximumBytes?: number } = {},
): Promise<Record<string, unknown>> {
  const contentLength = Number(request.headers.get("content-length"));
  if (maximumBytes && Number.isFinite(contentLength) && contentLength > maximumBytes) {
    throw createRequestTooLargeError();
  }

  let requestBody: string;
  try {
    requestBody = maximumBytes && request.body
      ? await readLimitedBody(request.body, maximumBytes)
      : await request.text();
  } catch (error) {
    if (readHttpError(error).status === 413) throw error;
    throw createHttpError("O corpo do pedido não contém JSON válido.", 400);
  }

  let payload: unknown;
  try {
    payload = JSON.parse(requestBody);
  } catch {
    throw createHttpError("O corpo do pedido não contém JSON válido.", 400);
  }

  const record = asRecord(payload);
  if (!record) {
    throw createHttpError("O corpo do pedido é inválido.", 400);
  }
  return record;
}

/**
 * Lê o corpo em streaming e interrompe a leitura assim que excede o limite,
 * porque o cabeçalho content-length pode faltar ou ser falso.
 */
async function readLimitedBody(body: ReadableStream<Uint8Array>, maximumBytes: number): Promise<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const chunks: string[] = [];
  let totalBytes = 0;

  while (true) {
    const { done, value: chunk } = await reader.read();
    if (done) break;

    totalBytes += chunk.byteLength;
    if (totalBytes > maximumBytes) {
      await reader.cancel().catch(() => undefined);
      throw createRequestTooLargeError();
    }
    chunks.push(decoder.decode(chunk, { stream: true }));
  }

  return chunks.join("") + decoder.decode();
}

function createRequestTooLargeError(): HttpError {
  return createHttpError("O corpo do pedido é demasiado grande.", 413, {
    error: "request_too_large",
  });
}

export function requestStringField(record: Record<string, unknown>, field: string): string {
  const fieldValue = record[field];
  if (typeof fieldValue !== "string") {
    throw createHttpError("O corpo do pedido é inválido.", 400, { error: "invalid_request" });
  }
  return fieldValue;
}

/**
 * Lê os estados, a mensagem e o payload de um erro capturado sem assumir o seu tipo.
 * Qualquer valor pode ser lançado, incluindo `null` ou uma string.
 */
export function readHttpError(
  error: unknown,
): Partial<Pick<HttpError, "status" | "message" | "payload" | "upstreamStatus">> {
  const errorRecord = asRecord(error);
  return {
    status: Number(errorRecord?.status) || undefined,
    upstreamStatus: Number(errorRecord?.upstreamStatus) || undefined,
    message: typeof errorRecord?.message === "string" ? errorRecord.message : undefined,
    payload: errorRecord?.payload,
  };
}

export function errorResponse(error: unknown): Response {
  const httpError = readHttpError(error);
  const status = httpError.status || 500;
  const payload = asRecord(httpError.payload);
  const body = payload?.error
    ? payload
    : {
      error: status >= 500 ? "upstream_error" : "invalid_request",
      message: httpError.message || "Erro inesperado.",
    };
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export function jsonResponse(
  body: unknown,
  { status = 200, cacheControl = "no-store", headers = {} }: {
    status?: number;
    cacheControl?: string;
    headers?: HeadersInit;
  } = {},
): Response {
  const responseHeaders = new Headers(headers);
  responseHeaders.set("Cache-Control", cacheControl);
  return Response.json(body, { status, headers: responseHeaders });
}
