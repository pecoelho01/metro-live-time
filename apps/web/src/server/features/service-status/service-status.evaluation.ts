import { isWithinServiceHours } from "@/app/(metro)/[network]/lib/departures";
import { getNetworkById } from "@/app/lib/metro/config";
import { hasStatusText, isLineStatusPayload } from "@/app/lib/metro/line-status";
import { isWaitingPayload } from "@/app/lib/metro/waiting";
import { isRecord } from "@/app/lib/records";
import { parseElevatorStatus } from "@/server/features/elevators/elevators.mapper";
import type { MeasurementErrorType, ServiceEvaluation } from "@/server/features/service-status/service-status.types";
import { hasFreshTimestamp, stationCodeFromRecord } from "@/server/features/stations/stations.freshness";
import { isClosedMetroResponse } from "@/server/features/stations/stations.mapper";
import { asRecord, readHttpError } from "@/server/http";

const LISBON_NETWORK = getNetworkById("lisbon");
// Evita incidentes falsos enquanto os primeiros e os últimos comboios ainda circulam.
const SERVICE_HOURS_MARGIN_MINUTES = 30;
const INVALID_RESPONSE_ERRORS = ["invalid_metro_response", "invalid_upstream_response"];
const CREDENTIALS_REFUSED_STATUSES = [401, 403];

const OPERATIONAL: ServiceEvaluation = { status: "operational", errorType: null };

function degraded(errorType: MeasurementErrorType): ServiceEvaluation {
  return { status: "degraded", errorType };
}

function outage(errorType: MeasurementErrorType): ServiceEvaluation {
  return { status: "outage", errorType };
}

/** Mede a API: uma linha interrompida é uma resposta correta. */
export function evaluateLineStatus(payload: unknown): ServiceEvaluation {
  if (!isLineStatusPayload(payload)) return outage("invalid_response");

  const hasEveryLine = LISBON_NETWORK.statusLines.every(
    (line) => hasStatusText(payload.resposta[line.toLowerCase()]),
  );
  return hasEveryLine ? OPERATIONAL : degraded("partial_data");
}

/** Um elevador avariado é informação válida; só a falta do estado conta como falha. */
export function evaluateElevators(html: string): ServiceEvaluation {
  const { stations } = parseElevatorStatus(html);
  if (stations.length === 0) return outage("empty_response");

  const hasMissingLabel = stations.some(
    (station) => station.equipment.some((elevator) => elevator.label === ""),
  );
  return hasMissingLabel ? degraded("partial_data") : OPERATIONAL;
}

export function evaluateWaitingTimes(payload: unknown, now: Date): ServiceEvaluation {
  // A circulação encerrada é uma resposta correta, a qualquer hora.
  if (isClosedMetroResponse(payload)) return OPERATIONAL;

  const isInService = isWithinServiceHours(now, SERVICE_HOURS_MARGIN_MINUTES);
  if (!isWaitingPayload(payload)) {
    return !isInService && isServiceMessage(payload) ? OPERATIONAL : outage("invalid_response");
  }

  return isInService ? evaluateFreshness(payload.resposta, now) : OPERATIONAL;
}

/** Com o metro fechado, a API pode responder com um texto em vez da lista de registos. */
function isServiceMessage(payload: unknown): boolean {
  if (!isRecord(payload) || !hasStatusText(payload.resposta)) return false;

  return payload.codigo === undefined || String(payload.codigo) === "200";
}

/** Basta metade das estações, porque alguns registos da API ficam permanentemente antigos. */
function evaluateFreshness(records: Array<Record<string, unknown>>, now: Date): ServiceEvaluation {
  const knownCodes = new Set(LISBON_NETWORK.stations.map((station) => station.code));
  const knownRecords = records.filter((record) => knownCodes.has(stationCodeFromRecord(record)));
  if (knownRecords.length === 0) return outage("empty_response");

  const freshRecords = knownRecords.filter((record) => hasFreshTimestamp(record, now));
  const minimumStations = LISBON_NETWORK.stations.length / 2;
  if (new Set(freshRecords.map(stationCodeFromRecord)).size >= minimumStations) return OPERATIONAL;

  const presentStations = new Set(knownRecords.map(stationCodeFromRecord)).size;
  return degraded(presentStations < minimumStations ? "partial_data" : "stale_data");
}

export function evaluateFailure(error: unknown): ServiceEvaluation {
  const { status, upstreamStatus, payload } = readHttpError(error);
  const errorCode = String(asRecord(payload)?.error);

  if (INVALID_RESPONSE_ERRORS.includes(errorCode)) return outage("invalid_response");
  if (status === 504 && !upstreamStatus) return outage("timeout");
  return outage(status ? "http_error" : "network_error");
}

/** Credenciais em falta ou recusadas são um problema nosso, não uma falha do Metro. */
export function isOwnConfigurationFailure(error: unknown): boolean {
  const { upstreamStatus, payload } = readHttpError(error);
  return asRecord(payload)?.error === "missing_credentials"
    || CREDENTIALS_REFUSED_STATUSES.includes(upstreamStatus ?? 0);
}
