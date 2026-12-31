import type { DepartureGroup } from "@/app/(metro)/[network]/lib/departures";

export interface DeparturesViewState {
  groups: DepartureGroup[];
  loading: boolean;
  estimatedFallback: boolean;
  isClosed: boolean;
  updatedAt: Date | null;
  refresh: () => Promise<void>;
}
