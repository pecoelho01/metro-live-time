import type { ServiceMeasurement } from "@/server/features/service-status/service-status.types";
import { createHttpError } from "@/server/http";
import { callSupabaseRpc, type SupabaseRpcDependencies } from "@/server/shared/supabase/supabase-rpc.client";

const RECORD_RPC = "record_service_status_checks";
const SUMMARY_RPC = "get_service_status_summary";

/** Erro público único, para não revelar a configuração nem o endereço do Supabase. */
export function createServiceStatusUnavailableError() {
  const message = "O histórico do estado dos serviços está temporariamente indisponível.";
  return createHttpError(message, 503, { error: "service_status_unavailable", message });
}

export async function recordServiceMeasurements(
  measurements: ServiceMeasurement[],
  dependencies: SupabaseRpcDependencies = {},
): Promise<number> {
  const body = {
    measurements: measurements.map(({ serviceId, status, latencyMs, errorType }) => (
      { service_id: serviceId, status, latency_ms: latencyMs, error_type: errorType }
    )),
  };

  const recordedCount = await callServiceStatusRpc(RECORD_RPC, body, dependencies);
  if (typeof recordedCount !== "number" || !Number.isInteger(recordedCount)) {
    logRpcFailure(RECORD_RPC);
    throw createServiceStatusUnavailableError();
  }
  return recordedCount;
}

export async function fetchServiceStatusSummary(dependencies: SupabaseRpcDependencies = {}): Promise<unknown> {
  return callServiceStatusRpc(SUMMARY_RPC, {}, dependencies);
}

async function callServiceStatusRpc(
  rpcName: string,
  body: Record<string, unknown>,
  dependencies: SupabaseRpcDependencies,
): Promise<unknown> {
  let httpStatus: number | undefined;
  try {
    const response = await callSupabaseRpc({
      rpcName,
      body,
      missingConfigurationError: createServiceStatusUnavailableError,
      ...dependencies,
    });
    httpStatus = response.status;
    if (response.ok) return JSON.parse(response.text);
  } catch {
    // O erro original pode conter o host do Supabase, por isso não é propagado nem registado.
  }

  logRpcFailure(rpcName, httpStatus);
  throw createServiceStatusUnavailableError();
}

function logRpcFailure(rpcName: string, httpStatus?: number): void {
  console.error("Falha na RPC do estado dos serviços.", { rpcName, httpStatus });
}
