import { isRecord } from "@/app/lib/records";

export interface WaitingPayload {
  resposta: Array<Record<string, unknown>>;
  /** Só vem preenchido quando o Metro indica a circulação encerrada. */
  isClosed?: boolean;
  [key: string]: unknown;
}

export function waitingPayloadForStation(
  payload: unknown,
  stationCode: string,
): WaitingPayload | null {
  if (!isWaitingPayload(payload)) {
    return null;
  }
  // Um encerramento vale para toda a rede e não tem registos para filtrar.
  if (isClosedWaitingPayload(payload)) {
    return payload;
  }

  const normalizedStationCode = stationCode.toUpperCase();
  const stationDepartures = payload.resposta.filter((record) => (
    String(record.stop_id || "").toUpperCase() === normalizedStationCode
  ));

  return stationDepartures.length > 0
    ? { ...payload, resposta: stationDepartures }
    : null;
}

export function isWaitingPayload(value: unknown): value is WaitingPayload {
  return isRecord(value) && Array.isArray(value.resposta) && value.resposta.every(isRecord);
}

export function isClosedWaitingPayload(payload: unknown): boolean {
  return isWaitingPayload(payload) && payload.isClosed === true;
}
