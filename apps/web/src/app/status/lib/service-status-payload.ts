import { isRecord } from "@/app/lib/records";
import type {
  ServiceDay,
  ServiceId,
  ServiceIncident,
  ServiceStatus,
  ServiceStatusPayload,
  ServiceSummary,
} from "@/app/lib/service-status.types";
import { SERVICE_IDS, STATUS_LABELS } from "@/app/status/lib/presentation";

const HISTORY_DAYS = 90;
const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function parseServiceStatus(payload: unknown): ServiceStatusPayload {
  if (!isServiceStatusPayload(payload)) throw new Error("Resposta do estado das fontes inválida.");
  return payload;
}

function isServiceStatusPayload(payload: unknown): payload is ServiceStatusPayload {
  if (!isRecord(payload)) return false;

  const { status, checkedAt, services, incidents } = payload;
  return isServiceStatus(status)
    && (checkedAt === null || isDateTime(checkedAt))
    && Array.isArray(services) && services.every(isServiceSummary) && hasEveryServiceOnce(services)
    && Array.isArray(incidents) && incidents.every(isServiceIncident);
}

function isServiceStatus(status: unknown): status is ServiceStatus {
  return typeof status === "string" && Object.hasOwn(STATUS_LABELS, status);
}

function isServiceId(id: unknown): id is ServiceId {
  return SERVICE_IDS.some((serviceId) => serviceId === id);
}

function isDateTime(isoDate: unknown) {
  return typeof isoDate === "string" && !Number.isNaN(Date.parse(isoDate));
}

/** Rejeita datas que não existem, como 30 de fevereiro, que o `Date` passaria para o mês seguinte. */
function isCalendarDay(date: unknown) {
  if (typeof date !== "string" || !DAY_PATTERN.test(date)) return false;

  const parsedDate = new Date(`${date}T00:00:00Z`);
  return !Number.isNaN(parsedDate.getTime()) && parsedDate.toISOString().startsWith(date);
}

function isUptime(percentage: unknown) {
  if (percentage === null) return true;
  return typeof percentage === "number" && percentage >= 0 && percentage <= 100;
}

function isServiceDay(day: unknown): day is ServiceDay {
  return isRecord(day) && isCalendarDay(day.date) && isServiceStatus(day.status) && isUptime(day.uptimePercentage);
}

function isServiceSummary(service: unknown): service is ServiceSummary {
  if (!isRecord(service)) return false;

  const { id, status, uptimePercentage, days } = service;
  return isServiceId(id) && isServiceStatus(status) && isUptime(uptimePercentage)
    && Array.isArray(days) && days.length <= HISTORY_DAYS && days.every(isServiceDay);
}

function hasEveryServiceOnce(services: ServiceSummary[]) {
  return services.length === SERVICE_IDS.length
    && SERVICE_IDS.every((serviceId) => services.some((service) => service.id === serviceId));
}

function isServiceIncident(incident: unknown): incident is ServiceIncident {
  if (!isRecord(incident)) return false;

  const { id, serviceId, status, startedAt, endedAt } = incident;
  return typeof id === "string" && id !== ""
    && isServiceId(serviceId)
    && (status === "degraded" || status === "outage")
    && isDateTime(startedAt)
    && (endedAt === null || isDateTime(endedAt));
}
