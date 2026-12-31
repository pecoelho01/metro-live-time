const REALTIME_MAX_AGE_MS = 5 * 60_000;

export function stationCodeFromRecord(record: Record<string, unknown>): string {
  return String(record.stop_id || "").trim().toUpperCase();
}

export function hasFreshTimestamp(record: Record<string, unknown>, now: Date): boolean {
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
