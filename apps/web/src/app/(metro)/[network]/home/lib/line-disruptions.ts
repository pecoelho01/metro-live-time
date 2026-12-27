import {
  formatLineReason,
  formatLineStatus,
  isLineOperational,
  type LineStatus,
} from "@/app/(metro)/[network]/lib/status-utils";
import type { NetworkConfig, Station } from "@/app/lib/metro/types";

export function getLineDisruptions(
  network: NetworkConfig,
  lineStatuses: LineStatus[],
): LineStatus[] {
  if (network.dataMode !== "live") {
    return [];
  }

  return lineStatuses.filter(({ value }) => !isLineOperational(value));
}

export function getStationDisruptions(station: Station, disruptions: LineStatus[]): LineStatus[] {
  return disruptions.filter(({ line }) => station.lines.includes(line));
}

export function getLineDisruptionDescription(value: unknown): string {
  return formatLineReason(value) || formatLineStatus(value);
}
