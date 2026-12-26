import { getStationExits } from "@/server/features/station-exits/station-exits.service";
import type { StationExit } from "@/server/features/station-exits/station-exits.types";
import { errorResponse, jsonResponse } from "@/server/http";

export const runtime = "nodejs";

const CATALOG_CACHE_CONTROL = "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800";

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  try {
    const exits = await getStationExits(
      url.searchParams.get("name"),
      url.searchParams.get("code"),
      url.searchParams.get("lat"),
      url.searchParams.get("lon"),
    );
    return jsonResponse(exits, {
      cacheControl: areCatalogExits(exits) ? CATALOG_CACHE_CONTROL : "no-store",
    });
  } catch (error) {
    return errorResponse(error);
  }
}

// As saídas do OpenStreetMap e as listas vazias podem resultar de uma falha temporária do catálogo.
function areCatalogExits(exits: StationExit[]): boolean {
  return exits.length > 0 && exits.every((exit) => exit.source === "station-signage");
}
