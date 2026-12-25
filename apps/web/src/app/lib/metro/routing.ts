import { slugify } from "@/app/lib/text";
import type { NetworkConfig, Station } from "@/app/lib/metro/types";

export function stationSlug(station: Station, network: NetworkConfig): string {
  const baseSlug = slugify(station.name);
  const hasDuplicate = network.stations.some(
    (candidate) => candidate.code !== station.code && slugify(candidate.name) === baseSlug,
  );

  return hasDuplicate ? `${baseSlug}-${slugify(station.code)}` : baseSlug;
}

export function stationFromSlug(slug: string, network: NetworkConfig): Station | null {
  const normalizedSlug = slugify(slug);

  return network.stations.find((station) => stationSlug(station, network) === normalizedSlug) ?? null;
}
