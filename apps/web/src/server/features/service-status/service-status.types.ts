import type { ServiceId, ServiceStatus } from "@/app/lib/service-status.types";

export type MeasurementStatus = Exclude<ServiceStatus, "no_data">;

export type MeasurementErrorType =
  | "timeout"
  | "network_error"
  | "http_error"
  | "invalid_response"
  | "empty_response"
  | "partial_data"
  | "stale_data";

export interface ServiceEvaluation {
  status: MeasurementStatus;
  errorType: MeasurementErrorType | null;
}

export interface ServiceMeasurement extends ServiceEvaluation {
  serviceId: ServiceId;
  latencyMs: number;
}
