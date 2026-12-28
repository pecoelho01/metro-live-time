import { createHttpError, fetchJson, readHttpError } from "@/server/http";

const METRO_API_BASE_URL =
  "https://api.metrolisboa.pt:8243/estadoServicoML/1.0.1";
const METRO_TOKEN_URL = "https://api.metrolisboa.pt:8243/token";
const TOKEN_EXPIRY_MARGIN_MS = 30_000;
const DEFAULT_TOKEN_LIFETIME_SECONDS = 3_600;

interface MetroAccessToken {
  access_token?: unknown;
  expires_in?: unknown;
}

interface CachedAccessToken {
  value: string;
  expiresAt: number;
}

interface MetroApiRequestOptions {
  timeout?: number;
}

/** Erro comum às respostas do Metro que não têm o formato esperado; não inclui dados do fornecedor. */
export function createInvalidMetroResponseError() {
  const message = "A API do Metro devolveu uma resposta inválida.";
  return createHttpError(message, 502, { error: "invalid_metro_response", message });
}

export class MetroApiClient {
  private cachedAccessToken: CachedAccessToken | null = null;

  async get<T = unknown>(path: string, options: MetroApiRequestOptions = {}): Promise<T> {
    const deadline = options.timeout
      ? Date.now() + options.timeout
      : null;
    const accessToken = await this.getAccessToken(remainingTimeout(deadline));
    const normalizedPath = path.replace(/^\/+/, "");

    return fetchJson<T>(`${METRO_API_BASE_URL}/${normalizedPath}`, {
      headers: { accept: "application/json", authorization: `Bearer ${accessToken}` },
      timeout: remainingTimeout(deadline),
    });
  }

  private async getAccessToken(timeout?: number): Promise<string> {
    if (process.env.METRO_API_TOKEN) {
      return process.env.METRO_API_TOKEN;
    }

    const encodedCredentials = encodeConsumerCredentials();
    if (this.cachedAccessToken && !isAboutToExpire(this.cachedAccessToken)) {
      return this.cachedAccessToken.value;
    }

    this.cachedAccessToken = await requestAccessToken(encodedCredentials, timeout);
    return this.cachedAccessToken.value;
  }
}

function encodeConsumerCredentials(): string {
  const consumerKey = process.env.METRO_CONSUMER_KEY;
  const consumerSecret = process.env.METRO_CONSUMER_SECRET;
  if (!consumerKey || !consumerSecret) {
    throw createHttpError(
      "Define as credenciais do Metro para consultar os tempos reais.",
      503,
      { error: "missing_credentials" },
    );
  }

  return Buffer.from(`${consumerKey}:${consumerSecret}`).toString("base64");
}

function isAboutToExpire(accessToken: CachedAccessToken): boolean {
  return Date.now() >= accessToken.expiresAt - TOKEN_EXPIRY_MARGIN_MS;
}

async function requestAccessToken(
  encodedCredentials: string,
  timeout: number | undefined,
): Promise<CachedAccessToken> {
  const token = await fetchJson<MetroAccessToken | null>(METRO_TOKEN_URL, {
    method: "POST",
    headers: {
      accept: "application/json",
      authorization: `Basic ${encodedCredentials}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
    timeout,
  }).catch(throwTokenError);

  const accessToken = token?.access_token;
  if (typeof accessToken !== "string" || accessToken.trim() === "") {
    throw createInvalidMetroResponseError();
  }

  return { value: accessToken, expiresAt: Date.now() + tokenLifetimeSeconds(token?.expires_in) * 1_000 };
}

/** Uma duração ilegível deixaria o token em cache para sempre. */
function tokenLifetimeSeconds(expiresIn: unknown): number {
  const seconds = Number(expiresIn);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : DEFAULT_TOKEN_LIFETIME_SECONDS;
}

/** Mantém os estados HTTP, o público e o do fornecedor, mas descarta a mensagem e o payload. */
function throwTokenError(error: unknown): never {
  const { status, upstreamStatus } = readHttpError(error);
  throw createHttpError("Não foi possível autenticar na API do Metro.", status, undefined, upstreamStatus);
}

function remainingTimeout(deadline: number | null): number | undefined {
  if (deadline === null) {
    return undefined;
  }

  const remainingMilliseconds = deadline - Date.now();
  if (remainingMilliseconds <= 0) {
    throw createHttpError("O pedido à API do Metro excedeu o tempo limite.", 504);
  }

  return remainingMilliseconds;
}

export const metroApiClient = new MetroApiClient();
