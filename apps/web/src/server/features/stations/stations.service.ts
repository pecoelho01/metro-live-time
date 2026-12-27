import { waitingPayloadForStation } from "@/app/lib/metro/waiting";
import { stationsGateway, type StationsGateway } from "@/server/features/stations/stations.gateway";

const WAITING_SNAPSHOT_CACHE_MS = 5_000;
const WAITING_ATTEMPT_TIMEOUT_MS = 4_000;

interface CachedWaitingSnapshot {
  value: unknown;
  expiresAt: number;
}

export class StationsService {
  private cachedSnapshot: CachedWaitingSnapshot | null = null;
  private snapshotRequest: Promise<unknown> | null = null;

  constructor(private readonly gateway: Pick<StationsGateway, "fetchWaitingTimes">) {}

  async getDepartures(stationCode: string): Promise<unknown> {
    const normalizedStationCode = stationCode.toUpperCase();

    if (normalizedStationCode === "ALL") {
      return this.getWaitingSnapshot();
    }

    try {
      const snapshot = await this.getWaitingSnapshot();
      const stationPayload = waitingPayloadForStation(snapshot, normalizedStationCode);

      if (stationPayload) {
        return stationPayload;
      }
    } catch {
      // Mantém disponível a consulta isolada quando o snapshot global falha.
    }

    return this.gateway.fetchWaitingTimes(normalizedStationCode, WAITING_ATTEMPT_TIMEOUT_MS);
  }

  private async getWaitingSnapshot(): Promise<unknown> {
    if (this.cachedSnapshot && Date.now() < this.cachedSnapshot.expiresAt) {
      return this.cachedSnapshot.value;
    }

    if (this.snapshotRequest) {
      return this.snapshotRequest;
    }

    this.snapshotRequest = this.gateway
      .fetchWaitingTimes("ALL", WAITING_ATTEMPT_TIMEOUT_MS)
      .then((snapshot) => {
        this.cachedSnapshot = {
          value: snapshot,
          expiresAt: Date.now() + WAITING_SNAPSHOT_CACHE_MS,
        };

        return snapshot;
      })
      .finally(() => {
        this.snapshotRequest = null;
      });

    return this.snapshotRequest;
  }
}

export const stationsService = new StationsService(stationsGateway);
