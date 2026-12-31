import { isClosedWaitingPayload, waitingPayloadForStation, type WaitingPayload } from "@/app/lib/metro/waiting";
import { stationsGateway, type StationsGateway } from "@/server/features/stations/stations.gateway";
import { mapWaitingResponse } from "@/server/features/stations/stations.mapper";
import { createInvalidMetroResponseError } from "@/server/shared/metro-api/metro-api.client";

const WAITING_SNAPSHOT_CACHE_MS = 5_000;
const WAITING_ATTEMPT_TIMEOUT_MS = 4_000;

interface CachedWaitingSnapshot {
  value: WaitingPayload;
  expiresAt: number;
}

export class StationsService {
  private cachedSnapshot: CachedWaitingSnapshot | null = null;
  private snapshotRequest: Promise<WaitingPayload> | null = null;

  constructor(private readonly gateway: Pick<StationsGateway, "fetchWaitingTimes">) {}

  async getDepartures(stationCode: string): Promise<WaitingPayload> {
    const normalizedStationCode = stationCode.toUpperCase();

    if (normalizedStationCode === "ALL") {
      return this.getWaitingSnapshot();
    }

    let hasNetworkRecords = false;
    try {
      const snapshot = await this.getWaitingSnapshot();
      const stationPayload = waitingPayloadForStation(snapshot, normalizedStationCode);

      if (stationPayload) {
        return stationPayload;
      }
      hasNetworkRecords = snapshot.resposta.length > 0;
    } catch {
      // Mantém disponível a consulta isolada quando o snapshot global falha.
    }

    const response = await this.gateway.fetchWaitingTimes(normalizedStationCode, WAITING_ATTEMPT_TIMEOUT_MS);
    const stationPayload = mapWaitingResponse(response);
    // A frase numa só estação não fecha a rede quando há registos de outras.
    if (hasNetworkRecords && isClosedWaitingPayload(stationPayload)) throw createInvalidMetroResponseError();
    return stationPayload;
  }

  private async getWaitingSnapshot(): Promise<WaitingPayload> {
    if (this.cachedSnapshot && Date.now() < this.cachedSnapshot.expiresAt) {
      return this.cachedSnapshot.value;
    }

    if (this.snapshotRequest) {
      return this.snapshotRequest;
    }

    this.snapshotRequest = this.gateway
      .fetchWaitingTimes("ALL", WAITING_ATTEMPT_TIMEOUT_MS)
      .then((response) => {
        const snapshot = mapWaitingResponse(response);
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
