import { fetchInterruptionSummaryPayload } from "@/server/features/interruptions/interruptions.gateway";
import { mapInterruptionSummary } from "@/server/features/interruptions/interruptions.mapper";
import type { SupabaseRpcDependencies } from "@/server/shared/supabase/supabase-rpc.client";

export async function getInterruptionSummary(dependencies: SupabaseRpcDependencies = {}) {
  return mapInterruptionSummary(await fetchInterruptionSummaryPayload(dependencies));
}

const INTERRUPTION_SUMMARY_CACHE_MS = 5 * 60_000;

export type InterruptionSummary = Awaited<ReturnType<typeof getInterruptionSummary>>;

interface CachedSummary {
  value: InterruptionSummary;
  expiresAt: number;
}

export class CachedInterruptionSummary {
  private cachedSummary: CachedSummary | null = null;
  private summaryRequest: Promise<InterruptionSummary> | null = null;

  constructor(private readonly loadSummary: () => Promise<InterruptionSummary>) {}

  async getSummary(): Promise<InterruptionSummary> {
    if (this.cachedSummary && Date.now() < this.cachedSummary.expiresAt) {
      return this.cachedSummary.value;
    }
    if (this.summaryRequest) {
      return this.summaryRequest;
    }

    this.summaryRequest = this.loadSummary()
      .then((summary) => {
        this.cachedSummary = { value: summary, expiresAt: Date.now() + INTERRUPTION_SUMMARY_CACHE_MS };

        return summary;
      })
      .finally(() => {
        this.summaryRequest = null;
      });

    return this.summaryRequest;
  }
}

export const cachedInterruptionSummary = new CachedInterruptionSummary(() => getInterruptionSummary());
