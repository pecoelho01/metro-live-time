import type { HealthCheck, HealthLineCheck, HealthStatus } from "@/app/admin/status/lib/types";
import { getNetworkById } from "@/app/lib/metro/config";
import { hasStatusText } from "@/app/lib/metro/line-status";
import { destinationLineOptions, destinationLines } from "@/app/lib/metro/lisbon/data";
import { normalizeText } from "@/app/lib/text";
import { elevatorsService } from "@/server/features/elevators/elevators.service";
import { lineStatusService } from "@/server/features/line-status/line-status.service";
import { stationsService } from "@/server/features/stations/stations.service";
import { getInterruptionSummary } from "@/server/features/interruptions/interruptions.service";
import { asRecord, readHttpError } from "@/server/http";

const LISBON_NETWORK = getNetworkById("lisbon");
const REALTIME_MAX_AGE_MS = 5 * 60_000;
// Os identificadores operacionais terminam na letra da respetiva linha.
const LINE_BY_TRAIN_SUFFIX: Record<string, string> = {
  A: "Azul",
  B: "Amarela",
  C: "Verde",
  D: "Vermelha",
};
const LISBON_LINE_ALIASES: Record<string, string> = {
  am: "Amarela",
  amarela: "Amarela",
  az: "Azul",
  azul: "Azul",
  vd: "Verde",
  vr: "Verde",
  verde: "Verde",
  vm: "Vermelha",
  vermelha: "Vermelha",
};

interface CheckResult {
  detail: string;
  status: HealthStatus;
  lineChecks?: HealthLineCheck[];
}

export async function getAdminHealth() {
  const checks = await Promise.all([
    runCheck("line-status", "Estado das linhas", checkLineStatus),
    runCheck("waiting-times", "Tempos em tempo real", checkWaitingTimes),
    runCheck("elevators", "Elevadores", checkElevators),
    runCheck("interruptions", "Histórico de interrupções", checkInterruptions),
  ]);

  return {
    status: overallHealthStatus(checks),
    checkedAt: new Date().toISOString(),
    checks,
    configuration: {
      metroCredentials: Boolean(
        process.env.METRO_API_TOKEN
        || (process.env.METRO_CONSUMER_KEY && process.env.METRO_CONSUMER_SECRET),
      ),
      interruptionHistory: Boolean(
        process.env.SUPABASE_URL
        && (process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY),
      ),
    },
  };
}

async function checkLineStatus(): Promise<CheckResult> {
  const { status: { resposta: statusByLine }, source } = await lineStatusService.getStatusWithSource();

  const lineChecks = LISBON_NETWORK.statusLines.map((name): HealthLineCheck => {
    const receivedStatus = statusByLine[name.toLowerCase()];
    const lineStatusText = hasStatusText(receivedStatus) ? receivedStatus.trim() : "";
    return {
      name,
      received: Boolean(lineStatusText),
      status: lineStatus(lineStatusText),
      detail: normalizeText(lineStatusText) === "ok"
        ? "Operacional"
        : lineStatusText || "Sem informação",
    };
  });
  const receivedCount = lineChecks.filter((line) => line.received).length;
  const totalLines = LISBON_NETWORK.statusLines.length;

  const detail = `${receivedCount} / ${totalLines} linhas com estado atualizado`;
  const status = statusFromAvailableCount(receivedCount, totalLines);
  if (source === "principal") return { detail, status, lineChecks };

  return {
    detail: `${detail} pela fonte alternativa; a principal falhou`,
    status: status === "unavailable" ? status : "degraded",
    lineChecks,
  };
}

async function checkWaitingTimes(): Promise<CheckResult> {
  const waitingPayload = await stationsService.getDepartures("ALL");

  const realtimeSummary = summarizeRealtimeStations(waitingPayload.resposta);
  const availableLines = realtimeSummary.lineChecks.filter(
    (line) => line.status === "available",
  ).length;

  return {
    detail: `${realtimeSummary.stationCount} estações com tempos em tempo real`,
    status: statusFromAvailableCount(availableLines, realtimeSummary.lineChecks.length),
    lineChecks: realtimeSummary.lineChecks,
  };
}

async function checkElevators(): Promise<CheckResult> {
  const elevatorStatus = await elevatorsService.getStatus();
  const total = elevatorStatus.stations.reduce((sum, station) => sum + station.total, 0);
  const operational = elevatorStatus.stations.reduce((sum, station) => sum + station.operational, 0);
  return {
    detail: `${operational} / ${total} elevadores operacionais em ${elevatorStatus.stations.length} estações`,
    status: statusFromAvailableCount(operational, total),
  };
}

async function checkInterruptions(): Promise<string> {
  const interruptionSummary = await getInterruptionSummary();
  return `Atualizado ${String(interruptionSummary.updatedAt || "agora")}`;
}

export function overallHealthStatus(
  checks: Array<Pick<HealthCheck, "status" | "lineChecks">>,
): HealthStatus {
  const statuses = checks.flatMap((check) => [
    check.status,
    ...(check.lineChecks?.map((line) => line.status) ?? []),
  ]);

  if (statuses.includes("unavailable")) {
    return "unavailable";
  }

  if (statuses.includes("degraded")) {
    return "degraded";
  }

  return checks.length > 0 ? "available" : "unavailable";
}

export function summarizeRealtimeStations(
  records: Array<Record<string, unknown>>,
  now = new Date(),
): { stationCount: number; lineChecks: HealthLineCheck[] } {
  const stationCodesByLine = realtimeStationCodesByLine(records, now);
  const allStationCodes = new Set(
    [...stationCodesByLine.values()].flatMap((stationCodes) => ([...stationCodes])),
  );

  const lineChecks: HealthLineCheck[] = LISBON_NETWORK.statusLines.map((lineName) => {
    const stationsOnLine = LISBON_NETWORK.stations.filter(
      (station) => station.lines.includes(lineName),
    );
    const stationsWithRealtime = stationCodesByLine.get(lineName)?.size ?? 0;

    return {
      name: lineName,
      status: stationsWithRealtime > 0 ? "available" : "unavailable",
      detail: `${stationsWithRealtime} / ${stationsOnLine.length} estações`,
    };
  });

  return { stationCount: allStationCodes.size, lineChecks };
}

function realtimeStationCodesByLine(
  records: Array<Record<string, unknown>>,
  now: Date,
): Map<string, Set<string>> {
  const stationByCode = new Map(LISBON_NETWORK.stations.map((station) => [station.code, station]));
  const stationCodesByLine = new Map(
    LISBON_NETWORK.statusLines.map((lineName) => [lineName, new Set<string>()]),
  );

  for (const record of records) {
    const stationCode = stationCodeFromRecord(record);
    const station = stationByCode.get(stationCode);
    if (!station || !hasFreshTimestamp(record, now)) {
      continue;
    }

    for (const prediction of realtimePredictions(record)) {
      if (!isValidArrival(prediction.arrival)) {
        continue;
      }

      const lineName = lineFromPrediction(
        record,
        prediction.destination,
        prediction.trainId,
        station.lines,
      );
      if (lineName) {
        stationCodesByLine.get(lineName)?.add(stationCode);
      }
    }
  }

  return stationCodesByLine;
}

function stationCodeFromRecord(record: Record<string, unknown>): string {
  return String(record.stop_id || "").trim().toUpperCase();
}

function hasFreshTimestamp(record: Record<string, unknown>, now: Date): boolean {
  // A API envia a hora local de Lisboa no formato AAAAMMDDhhmmss, sem fuso horário.
  const timestamp = String(record.hora || "");
  if (!/^\d{14}$/.test(timestamp)) {
    return false;
  }

  const timestampMilliseconds = Date.UTC(
    Number(timestamp.slice(0, 4)),
    Number(timestamp.slice(4, 6)) - 1,
    Number(timestamp.slice(6, 8)),
    Number(timestamp.slice(8, 10)),
    Number(timestamp.slice(10, 12)),
    Number(timestamp.slice(12, 14)),
  );

  return Math.abs(lisbonWallClockMilliseconds(now) - timestampMilliseconds)
    <= REALTIME_MAX_AGE_MS;
}

/** Converte `now` na hora de parede de Lisboa, representada como se fosse UTC. */
function lisbonWallClockMilliseconds(now: Date): number {
  const lisbonDateParts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Lisbon",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);

  function readPart(type: Intl.DateTimeFormatPartTypes) {
    return Number(lisbonDateParts.find((part) => part.type === type)?.value);
  }

  return Date.UTC(
    readPart("year"),
    readPart("month") - 1,
    readPart("day"),
    readPart("hour"),
    readPart("minute"),
    readPart("second"),
  );
}

function realtimePredictions(record: Record<string, unknown>) {
  return [
    {
      arrival: record.tempoChegada1,
      destination: record.destino1 ?? record.destino,
      trainId: record.comboio,
    },
    {
      arrival: record.tempoChegada2,
      destination: record.destino2 ?? record.destino,
      trainId: record.comboio2,
    },
    {
      arrival: record.tempoChegada3,
      destination: record.destino3 ?? record.destino,
      trainId: record.comboio3,
    },
  ];
}

function isValidArrival(value: unknown): boolean {
  if (
    value == null
    || (typeof value !== "number" && typeof value !== "string")
    || (typeof value === "string" && value.trim() === "")
  ) {
    return false;
  }

  return Number.isFinite(Number(value));
}

function lineFromPrediction(
  record: Record<string, unknown>,
  destination: unknown,
  trainId: unknown,
  stationLines: string[],
): string {
  const explicitLine = normalizedLineName(record.linha ?? record.line);
  if (explicitLine && stationLines.includes(explicitLine)) {
    return explicitLine;
  }

  const trainSuffix = String(trainId || "").trim().toUpperCase().at(-1) || "";
  const trainLine = LINE_BY_TRAIN_SUFFIX[trainSuffix];
  if (trainLine && stationLines.includes(trainLine)) {
    return trainLine;
  }

  const destinationCode = String(destination || "").trim();
  const lineOptions = destinationLineOptions[destinationCode];
  if (lineOptions) {
    const matchingLines = lineOptions.filter((lineName) => (stationLines.includes(lineName)));
    return matchingLines.length === 1 ? matchingLines[0] : "";
  }

  const destinationLine = destinationLines[destinationCode];
  return stationLines.includes(destinationLine) ? destinationLine : "";
}

function normalizedLineName(value: unknown): string {
  const normalizedValue = normalizeText(String(value || ""));
  return LISBON_LINE_ALIASES[normalizedValue] || "";
}

async function runCheck(
  id: string,
  name: string,
  operation: () => Promise<string | CheckResult>,
): Promise<HealthCheck> {
  const startedAt = process.hrtime.bigint();
  try {
    const result = await operation();
    const metadata: CheckResult = typeof result === "string"
      ? { detail: result, status: "available" }
      : result;
    return {
      id,
      name,
      status: metadata.status,
      latencyMs: elapsedMilliseconds(startedAt),
      detail: metadata.detail,
      ...("lineChecks" in metadata && metadata.lineChecks ? { lineChecks: metadata.lineChecks } : {}),
    };
  } catch (error) {
    const httpError = readHttpError(error);
    return {
      id,
      name,
      status: "unavailable",
      latencyMs: elapsedMilliseconds(startedAt),
      detail: safeErrorMessage(httpError),
      statusCode: diagnosticStatus(httpError) || null,
    };
  }
}

function elapsedMilliseconds(startedAt: bigint): number {
  return Math.round(Number(process.hrtime.bigint() - startedAt) / 1_000_000);
}

/** O diagnóstico é só para administradores, por isso mostra o estado real do fornecedor. */
function diagnosticStatus(error: ReturnType<typeof readHttpError>): number | undefined {
  return error.upstreamStatus || error.status;
}

function safeErrorMessage(error: ReturnType<typeof readHttpError>): string {
  const status = diagnosticStatus(error);
  if (status === 401 || status === 403) {
    return "A fonte recusou as credenciais configuradas.";
  }

  const payload = asRecord(error.payload);
  if (status === 503 && payload?.error === "missing_credentials") {
    return "As credenciais do Metro não estão configuradas.";
  }
  if (status === 503 && payload?.error === "missing_supabase_config") {
    return "A ligação ao histórico não está configurada.";
  }
  if (status === 504) {
    return "A fonte excedeu o tempo limite.";
  }

  return "Não foi possível obter uma resposta válida da fonte.";
}

function lineStatus(value: string): HealthStatus {
  if (!value) {
    return "unavailable";
  }

  return normalizeText(value) === "ok" ? "available" : "degraded";
}

function statusFromAvailableCount(available: number, total: number): HealthStatus {
  if (total > 0 && available === total) {
    return "available";
  }

  return available > 0 ? "degraded" : "unavailable";
}
