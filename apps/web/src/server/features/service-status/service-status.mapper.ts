import type {
  ServiceDay,
  ServiceId,
  ServiceIncident,
  ServiceStatus,
  ServiceStatusPayload,
  ServiceSummary,
} from "@/app/lib/service-status.types";
import { isRecord } from "@/app/lib/records";
import { createServiceStatusUnavailableError } from "@/server/features/service-status/service-status.gateway";
import type { MeasurementStatus } from "@/server/features/service-status/service-status.types";

const SERVICE_IDS: ServiceId[] = ["waiting-times", "line-status", "elevators"];
const MEASUREMENT_STATUSES: MeasurementStatus[] = ["operational", "degraded", "outage"];
const STATUSES_BY_SEVERITY: ServiceStatus[] = ["outage", "degraded", "no_data", "operational"];
const HISTORY_DAYS = 90;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

interface LatestRow {
  serviceId: ServiceId;
  status: MeasurementStatus;
  checkedAt: string;
  isRecent: boolean;
}

interface DayRow {
  serviceId: ServiceId;
  day: string;
  total: number;
  outages: number;
  hasConfirmedOutage: boolean;
  hasConfirmedDegradation: boolean;
}

/** Valida o resumo devolvido pela base de dados e preenche os dias sem medições. */
export function mapServiceStatusSummary(payload: unknown): ServiceStatusPayload {
  const summary = requireRecord(payload);
  const dates = historyDates(requireDate(summary.today));
  const latestRows = requireRows(summary.latest).map(readLatestRow);
  const dayRows = requireRows(summary.days).map(readDayRow);

  const services = SERVICE_IDS.map((id) => summarizeService(id, dates, latestRows, dayRows));

  return {
    status: worstStatus(services.map((service) => service.status)),
    checkedAt: mostRecentTimestamp(latestRows.map((row) => row.checkedAt)),
    services,
    incidents: requireRows(summary.incidents).map(readIncident),
  };
}

function summarizeService(id: ServiceId, dates: string[], latestRows: LatestRow[], dayRows: DayRow[]): ServiceSummary {
  const latest = latestRows.find((row) => row.serviceId === id);
  const rowByDate = new Map(dayRows.filter((row) => row.serviceId === id).map((row) => [row.day, row]));
  const measuredRows = dates.flatMap((date) => rowByDate.get(date) ?? []);
  const total = measuredRows.reduce((sum, row) => sum + row.total, 0);
  const outages = measuredRows.reduce((sum, row) => sum + row.outages, 0);

  return {
    id,
    status: latest?.isRecent ? latest.status : "no_data",
    uptimePercentage: uptimePercentage(total, outages),
    days: dates.map((date) => summarizeDay(date, rowByDate.get(date))),
  };
}

function summarizeDay(date: string, row: DayRow | undefined): ServiceDay {
  if (!row) return { date, status: "no_data", uptimePercentage: null };

  return { date, status: dayStatus(row), uptimePercentage: uptimePercentage(row.total, row.outages) };
}

function dayStatus(row: DayRow): ServiceStatus {
  if (row.hasConfirmedOutage) return "outage";
  return row.hasConfirmedDegradation ? "degraded" : "operational";
}

/** Arredonda para baixo, para nunca mostrar 100% quando houve alguma falha. */
function uptimePercentage(total: number, outages: number): number | null {
  if (total === 0) return null;
  return Math.floor((total - outages) * 10_000 / total) / 100;
}

function worstStatus(statuses: ServiceStatus[]): ServiceStatus {
  return STATUSES_BY_SEVERITY.find((status) => statuses.includes(status)) ?? "no_data";
}

/** Os 90 dias que terminam em `today`, do mais antigo para o mais recente. */
function historyDates(today: string): string[] {
  const [year, month, day] = today.split("-").map(Number);
  return Array.from({ length: HISTORY_DAYS }, (_, index) => (
    new Date(Date.UTC(year, month - 1, day - (HISTORY_DAYS - 1 - index))).toISOString().slice(0, 10)
  ));
}

function mostRecentTimestamp(timestamps: string[]): string | null {
  return timestamps.reduce<string | null>(
    (latest, timestamp) => (latest === null || timestamp > latest ? timestamp : latest),
    null,
  );
}

function readLatestRow(row: Record<string, unknown>): LatestRow {
  return {
    serviceId: requireOneOf(row.service_id, SERVICE_IDS),
    status: requireOneOf(row.status, MEASUREMENT_STATUSES),
    checkedAt: requireTimestamp(row.checked_at),
    isRecent: requireBoolean(row.is_recent),
  };
}

function readDayRow(row: Record<string, unknown>): DayRow {
  const total = requireCount(row.total);
  const outages = requireCount(row.outages);
  if (total === 0 || outages > total) throw createServiceStatusUnavailableError();

  return {
    serviceId: requireOneOf(row.service_id, SERVICE_IDS),
    day: requireDate(row.day),
    total,
    outages,
    hasConfirmedOutage: requireBoolean(row.has_confirmed_outage),
    hasConfirmedDegradation: requireBoolean(row.has_confirmed_degradation),
  };
}

function readIncident(row: Record<string, unknown>): ServiceIncident {
  if (typeof row.id !== "string" || row.id === "") throw createServiceStatusUnavailableError();

  return {
    id: row.id,
    serviceId: requireOneOf(row.service_id, SERVICE_IDS),
    status: requireOneOf(row.status, ["degraded", "outage"] as const),
    startedAt: requireTimestamp(row.started_at),
    endedAt: row.ended_at === null ? null : requireTimestamp(row.ended_at),
  };
}

function requireRecord(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) throw createServiceStatusUnavailableError();
  return value;
}

function requireRows(value: unknown): Array<Record<string, unknown>> {
  if (!Array.isArray(value)) throw createServiceStatusUnavailableError();
  return value.map(requireRecord);
}

function requireOneOf<TOption extends string>(value: unknown, options: readonly TOption[]): TOption {
  const option = options.find((candidate) => candidate === value);
  if (option === undefined) throw createServiceStatusUnavailableError();
  return option;
}

function requireDate(value: unknown): string {
  if (typeof value !== "string" || !DATE_PATTERN.test(value) || Number.isNaN(Date.parse(value))) {
    throw createServiceStatusUnavailableError();
  }
  return value;
}

/** Devolve o instante em ISO 8601 UTC, que também permite comparar instantes como texto. */
function requireTimestamp(value: unknown): string {
  if (typeof value !== "string" || Number.isNaN(Date.parse(value))) throw createServiceStatusUnavailableError();
  return new Date(value).toISOString();
}

function requireCount(value: unknown): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw createServiceStatusUnavailableError();
  }
  return value;
}

function requireBoolean(value: unknown): boolean {
  if (typeof value !== "boolean") throw createServiceStatusUnavailableError();
  return value;
}
