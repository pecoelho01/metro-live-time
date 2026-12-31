import type {
  ServiceDay,
  ServiceId,
  ServiceIncident,
  ServiceStatus,
} from "@/app/lib/service-status.types";

/** Pela ordem em que são apresentadas. */
export const SERVICE_IDS: ServiceId[] = ["waiting-times", "line-status", "elevators"];

export const SERVICE_NAMES: Record<ServiceId, string> = {
  "waiting-times": "Tempos de espera",
  "line-status": "Estado das linhas",
  elevators: "Elevadores",
};

export const STATUS_LABELS: Record<ServiceStatus, string> = {
  operational: "Operacional",
  degraded: "Com problemas",
  outage: "Em baixo",
  no_data: "Sem dados",
};

export const OVERALL_STATUS_LABELS: Record<ServiceStatus, string> = {
  operational: "Fontes de dados a funcionar",
  degraded: "Fontes de dados com problemas",
  outage: "Falha nas fontes de dados",
  no_data: "Sem dados de uma ou mais fontes",
};

/** O maior valor abaixo de 100 com duas casas: uma falha curta nunca é arredondada para "100%". */
const HIGHEST_PARTIAL_UPTIME = 99.99;
const LISBON_TIME_ZONE = "Europe/Lisbon";

const uptimeFormat = new Intl.NumberFormat("pt-PT", { maximumFractionDigits: 2 });
// A data e a hora são formatadas em separado porque o separador do `Intl` varia entre browsers.
const dateFormat = new Intl.DateTimeFormat("pt-PT", { day: "numeric", month: "long", timeZone: LISBON_TIME_ZONE });
const timeFormat = new Intl.DateTimeFormat("pt-PT", { hour: "2-digit", minute: "2-digit", timeZone: LISBON_TIME_ZONE });
const dayFormat = new Intl.DateTimeFormat("pt-PT", { day: "numeric", month: "long", timeZone: "UTC" });

export function formatUptime(percentage: number | null) {
  if (percentage === null) return STATUS_LABELS.no_data;

  const shownPercentage = percentage < 100 ? Math.min(percentage, HIGHEST_PARTIAL_UPTIME) : percentage;
  return `${uptimeFormat.format(shownPercentage)}%`;
}

export function formatDateTime(isoDate: string) {
  const date = new Date(isoDate);
  return `${dateFormat.format(date)} às ${timeFormat.format(date)}`;
}

/** O dia já vem em hora de Lisboa: é lido e formatado em UTC, para não mudar com o fuso do dispositivo. */
export function formatDay(date: string) {
  return dayFormat.format(new Date(`${date}T12:00:00Z`));
}

/** Resumo das barras para os leitores de ecrã. */
export function describeHistory(days: ServiceDay[]) {
  const descriptions: [ServiceStatus, string, string][] = [
    ["operational", "operacional", "operacionais"],
    ["degraded", "com problemas", "com problemas"],
    ["outage", "em baixo", "em baixo"],
    ["no_data", "sem dados", "sem dados"],
  ];
  const counts = descriptions.flatMap(([status, singular, plural]) => {
    const count = days.filter((day) => day.status === status).length;
    return count === 0 ? [] : [`${count} ${count === 1 ? singular : plural}`];
  });

  return `Histórico de ${days.length} ${days.length === 1 ? "dia" : "dias"}: ${counts.join(", ")}`;
}

/** Os incidentes abertos primeiro e, depois, os mais recentes. */
export function sortIncidents(incidents: ServiceIncident[]) {
  return [...incidents].sort((first, second) => {
    const openFirst = Number(second.endedAt === null) - Number(first.endedAt === null);
    return openFirst || Date.parse(second.startedAt) - Date.parse(first.startedAt);
  });
}
