import { isWaitingPayload, waitingPayloadForStation } from "@/app/lib/metro/waiting";

const ALL_STATIONS_CODE = "ALL";
const MINIMUM_STATIONS_FOR_SHARED_REQUEST = 2;

/**
 * Prepara os pedidos de tempos de um ciclo de atualização e devolve a função que dá a resposta de cada estação.
 * Com duas ou mais estações, faz um único pedido de toda a rede; se este falhar, cada estação faz o seu.
 * Com uma só estação, mantém o pedido dessa estação, que é cerca de dez vezes mais leve.
 */
export function requestWaitingTimes(stationCodes: string[], signal: AbortSignal) {
  if (new Set(stationCodes).size < MINIMUM_STATIONS_FOR_SHARED_REQUEST) {
    return (stationCode: string) => fetchWaitingPayload(stationCode, signal);
  }

  const networkRequest = fetchNetworkWaitingPayload(signal);

  return async function loadStationPayload(stationCode: string): Promise<unknown> {
    let networkPayload: unknown;
    try {
      networkPayload = await networkRequest;
    } catch {
      signal.throwIfAborted();
      return fetchWaitingPayload(stationCode, signal);
    }

    // Uma estação ausente fica sem registos e mostra a estimativa, sem contar como falha do pedido.
    return waitingPayloadForStation(networkPayload, stationCode);
  };
}

async function fetchNetworkWaitingPayload(signal: AbortSignal): Promise<unknown> {
  const payload = await fetchWaitingPayload(ALL_STATIONS_CODE, signal);
  if (!isWaitingPayload(payload)) throw new Error("Resposta de tempos inválida.");
  return payload;
}

async function fetchWaitingPayload(stationCode: string, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(`/api/waiting/${encodeURIComponent(stationCode)}`, { cache: "no-store", signal });
  const payload: unknown = await response.json();
  if (!response.ok) throw new Error("Não foi possível consultar os tempos reais.");
  return payload;
}
