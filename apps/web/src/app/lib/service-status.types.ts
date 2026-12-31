export type ServiceStatus = "operational" | "degraded" | "outage" | "no_data";

export type ServiceId = "waiting-times" | "line-status" | "elevators";

export interface ServiceDay {
  /** Dia em Europe/Lisbon, no formato AAAA-MM-DD. */
  date: string;
  status: ServiceStatus;
  /** Percentagem de 0 a 100, ou null quando não houve medições. */
  uptimePercentage: number | null;
}

export interface ServiceSummary {
  id: ServiceId;
  status: ServiceStatus;
  uptimePercentage: number | null;
  /** 90 dias, do mais antigo para o mais recente. */
  days: ServiceDay[];
}

export interface ServiceIncident {
  id: string;
  serviceId: ServiceId;
  status: "degraded" | "outage";
  startedAt: string;
  /** null enquanto o incidente estiver aberto. */
  endedAt: string | null;
}

export interface ServiceStatusPayload {
  status: ServiceStatus;
  /** Última medição, em ISO 8601, ou null quando ainda não há nenhuma. */
  checkedAt: string | null;
  services: ServiceSummary[];
  incidents: ServiceIncident[];
}
