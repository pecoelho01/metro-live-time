import { isLineStatusPayload, type LineStatusPayload } from "@/app/lib/metro/line-status";
import {
  lineStatusGateway,
  type LineStatusGateway,
} from "@/server/features/line-status/line-status.gateway";
import { mapAlternativeLineStatus } from "@/server/features/line-status/line-status.mapper";
import { readHttpError } from "@/server/http";
import { createInvalidMetroResponseError } from "@/server/shared/metro-api/metro-api.client";

const LINE_STATUS_CACHE_MS = 15_000;
/** Depois de a fonte principal falhar, a alternativa passa a ser tentada primeiro durante este tempo. */
const PRIMARY_COOLDOWN_MS = 60_000;

type LineStatusSource = "principal" | "alternativa";

interface SourcedLineStatus {
  status: LineStatusPayload;
  source: LineStatusSource;
}

interface CachedLineStatus {
  value: SourcedLineStatus;
  expiresAt: number;
}

export class LineStatusService {
  private cachedStatus: CachedLineStatus | null = null;
  private statusRequest: Promise<SourcedLineStatus> | null = null;
  private primaryCooldownEndsAt = 0;

  constructor(private readonly gateway: LineStatusGateway) {}

  async getStatus(): Promise<LineStatusPayload> {
    const { status } = await this.getStatusWithSource();
    return status;
  }

  /** A fonte é só para o servidor: o diagnóstico precisa de saber se a principal falhou. */
  async getStatusWithSource(): Promise<SourcedLineStatus> {
    if ( this.cachedStatus && Date.now() < this.cachedStatus.expiresAt) {
      return this.cachedStatus.value;
    }
    if (this.statusRequest) {
      return this.statusRequest;
    }

    this.statusRequest = this.requestStatus()
      .then((sourcedStatus) => {
        this.cachedStatus = { value: sourcedStatus, expiresAt: Date.now() + LINE_STATUS_CACHE_MS };

        return sourcedStatus;
      })
      .finally(() => {
        this.statusRequest = null;
      });

    return this.statusRequest;
  }

  /** Se as duas fontes falharem, o erro devolvido é sempre o da principal. */
  private async requestStatus(): Promise<SourcedLineStatus> {
    if (Date.now() < this.primaryCooldownEndsAt) {
      // A falha da alternativa já fica registada em `requestAlternative`.
      return this.requestAlternative().catch(() => this.requestPrimary());
    }

    try {
      return await this.requestPrimary();
    } catch (primaryError) {
      return this.requestAlternative().catch(() => {
        throw primaryError;
      });
    }
  }

  private async requestPrimary(): Promise<SourcedLineStatus> {
    try {
      const status = await this.gateway.fetchStatus();
      if (!isLineStatusPayload(status)) throw createInvalidMetroResponseError();
      this.primaryCooldownEndsAt = 0;
      return { status, source: "principal" };
    } catch (error) {
      this.primaryCooldownEndsAt = Date.now() + PRIMARY_COOLDOWN_MS;
      logStatusFailure("principal", error);
      throw error;
    }
  }

  private async requestAlternative(): Promise<SourcedLineStatus> {
    try {
      const status = mapAlternativeLineStatus(await this.gateway.fetchAlternativeStatus());
      return { status, source: "alternativa" };
    } catch (error) {
      logStatusFailure("alternativa", error);
      throw error;
    }
  }
}

/** Só a fonte e os estados HTTP: a mensagem e o payload do erro podem ter dados do fornecedor. */
function logStatusFailure(source: LineStatusSource, error: unknown) {
  const { status, upstreamStatus } = readHttpError(error);
  console.warn("Falha ao consultar o estado das linhas.", { source, status, upstreamStatus });
}

export const lineStatusService = new LineStatusService(lineStatusGateway);
