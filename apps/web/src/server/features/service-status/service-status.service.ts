import type { ServiceStatusPayload } from "@/app/lib/service-status.types";
import { fetchServiceStatusSummary } from "@/server/features/service-status/service-status.gateway";
import { mapServiceStatusSummary } from "@/server/features/service-status/service-status.mapper";

// Protege a base de dados de pedidos que contornem a CDN com query strings.
const SERVICE_STATUS_CACHE_MS = 30_000;

interface CachedServiceStatus {
  value: ServiceStatusPayload;
  expiresAt: number;
}

export class ServiceStatusService {
  private cachedStatus: CachedServiceStatus | null = null;
  private statusRequest: Promise<ServiceStatusPayload> | null = null;

  constructor(private readonly loadStatus: () => Promise<ServiceStatusPayload>) {}

  async getStatus(): Promise<ServiceStatusPayload> {
    if (this.cachedStatus && Date.now() < this.cachedStatus.expiresAt) {
      return this.cachedStatus.value;
    }
    if (this.statusRequest) {
      return this.statusRequest;
    }

    this.statusRequest = this.loadStatus()
      .then((status) => {
        this.cachedStatus = { value: status, expiresAt: Date.now() + SERVICE_STATUS_CACHE_MS };

        return status;
      })
      .finally(() => {
        this.statusRequest = null;
      });

    return this.statusRequest;
  }
}

async function loadServiceStatus(): Promise<ServiceStatusPayload> {
  return mapServiceStatusSummary(await fetchServiceStatusSummary());
}

export const serviceStatusService = new ServiceStatusService(loadServiceStatus);
