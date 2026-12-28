import {
  formatWait,
  type Departure,
  type DepartureGroup,
} from "@/app/(metro)/[network]/lib/departures";
import { formatLineStatus, type LineStatus } from "@/app/(metro)/[network]/lib/status-utils";
import { hasStatusText } from "@/app/lib/metro/line-status";
import type { NetworkConfig, Station } from "@/app/lib/metro/types";
import type { InterruptionSummary } from "@/server/features/interruptions/interruptions.service";
import type { Direction, LineStats, StationMatch } from "@/server/features/mcp/mcp.schemas";

export function toStationMatch(station: Station, network: NetworkConfig): StationMatch {
  return { code: station.code, name: station.name, network: network.slug, lines: [...station.lines] };
}

export function toDirection(group: DepartureGroup): Direction {
  return {
    line: group.line,
    destination: group.destination,
    source: group.source,
    trains: group.trains.map((departure) => ({
      destination: departure.destination,
      waitSeconds: toWaitSeconds(departure),
      wait: formatWait(departure),
    })),
  };
}

function toWaitSeconds(departure: Departure): number | null {
  if (departure.seconds != null) return departure.seconds;
  if (departure.minutes != null) return Math.max(0, Math.round(departure.minutes * 60));
  return null;
}

/** `null` significa que a fonte falhou ou não trouxe dados; zero interrupções é um valor real. */
export function toLineStats(
  lines: string[],
  statuses: LineStatus[] | null,
  summary: InterruptionSummary | null,
): LineStats[] {
  return lines.map((line) => {
    const status = statuses?.find((lineStatus) => lineStatus.line === line)?.value;

    return {
      line,
      status: hasStatusText(status) ? formatLineStatus(status) : null,
      interruptions: summary?.lines[line] ?? null,
    };
  });
}
