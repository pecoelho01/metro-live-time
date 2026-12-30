import { fetchJson } from "@/server/http";
import { metroApiClient, type MetroApiClient } from "@/server/shared/metro-api/metro-api.client";

const LINE_STATUS_URL =
  "https://app.metrolisboa.pt/status/getLinhas.php";
const ALTERNATIVE_LINE_STATUS_PATH = "estadoLinha/todos";
// Curto, para sobrar tempo para a outra fonte antes de o cliente desistir.
const LINE_STATUS_TIMEOUT_MS = 4_000;

export class LineStatusGateway {
  constructor(private readonly client: MetroApiClient) {}

  fetchStatus(): Promise<unknown> {
    return fetchJson(LINE_STATUS_URL, { headers: { accept: "application/json" }, timeout: LINE_STATUS_TIMEOUT_MS });
  }

  /** O prazo inclui a obtenção do token e o pedido. */
  fetchAlternativeStatus(): Promise<unknown> {
    return this.client.get(ALTERNATIVE_LINE_STATUS_PATH, { timeout: LINE_STATUS_TIMEOUT_MS });
  }
}

export const lineStatusGateway = new LineStatusGateway(metroApiClient);
