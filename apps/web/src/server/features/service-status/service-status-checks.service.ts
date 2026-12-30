import type { ServiceId } from "@/app/lib/service-status.types";
import { elevatorsGateway } from "@/server/features/elevators/elevators.gateway";
import { lineStatusGateway } from "@/server/features/line-status/line-status.gateway";
import {
  evaluateElevators,
  evaluateFailure,
  evaluateLineStatus,
  evaluateWaitingTimes,
  isOwnConfigurationFailure,
} from "@/server/features/service-status/service-status.evaluation";
import { recordServiceMeasurements } from "@/server/features/service-status/service-status.gateway";
import type { ServiceEvaluation, ServiceMeasurement } from "@/server/features/service-status/service-status.types";
import { stationsGateway } from "@/server/features/stations/stations.gateway";
import { readHttpError } from "@/server/http";

const WAITING_CHECK_TIMEOUT_MS = 10_000;

interface ServiceCheck<TResponse> {
  serviceId: ServiceId;
  request: () => Promise<TResponse>;
  evaluate: (response: TResponse) => ServiceEvaluation;
  /** Falhas que não dizem nada sobre a fonte e por isso não geram medição. */
  shouldDiscard?: (error: unknown) => boolean;
}

/** Usa os gateways, e não os services, para nunca medir uma resposta em cache ou de outra fonte. */
export async function measureServices(): Promise<ServiceMeasurement[]> {
  const measurements = await Promise.all([
    measureService({
      serviceId: "waiting-times",
      request: () => stationsGateway.fetchWaitingTimes("ALL", WAITING_CHECK_TIMEOUT_MS),
      evaluate: (payload) => evaluateWaitingTimes(payload, new Date()),
      shouldDiscard: isOwnConfigurationFailure,
    }),
    measureService({
      serviceId: "line-status",
      request: () => lineStatusGateway.fetchStatus(),
      evaluate: evaluateLineStatus,
    }),
    measureService({
      serviceId: "elevators",
      request: () => elevatorsGateway.fetchStatusPage(),
      evaluate: evaluateElevators,
    }),
  ]);

  return measurements.filter((measurement) => measurement !== null);
}

export async function checkServices(): Promise<number> {
  return recordServiceMeasurements(await measureServices());
}

async function measureService<TResponse>(check: ServiceCheck<TResponse>): Promise<ServiceMeasurement | null> {
  const { serviceId, request, evaluate, shouldDiscard } = check;
  const startedAt = performance.now();
  let latencyMs: number | null = null;

  try {
    const response = await request();
    latencyMs = elapsedMilliseconds(startedAt);
    return { serviceId, latencyMs, ...evaluate(response) };
  } catch (error) {
    if (shouldDiscard?.(error)) {
      const { upstreamStatus } = readHttpError(error);
      console.error(`Medição de ${serviceId} ignorada: credenciais em falta ou recusadas.`, { upstreamStatus });
      return null;
    }
    return { serviceId, latencyMs: latencyMs ?? elapsedMilliseconds(startedAt), ...evaluateFailure(error) };
  }
}

function elapsedMilliseconds(startedAt: number): number {
  return Math.round(performance.now() - startedAt);
}
