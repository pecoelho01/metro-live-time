import { getNetworkById } from "@/app/lib/metro/config";
import { stationsService } from "@/server/features/stations/stations.service";
import { errorResponse, jsonResponse } from "@/server/http";

export const runtime = "nodejs";

const LISBON_STATION_CODES = new Set(getNetworkById("lisbon").stations.map((station) => station.code));

interface StationRouteContext {
  params: Promise<{ station: string }>;
}

export async function GET(_request: Request, context: StationRouteContext): Promise<Response> {
  const { station: requestedStation } = await context.params;
  const stationCode = requestedStation.toUpperCase();

  if (stationCode !== "ALL" && !LISBON_STATION_CODES.has(stationCode)) {
    return jsonResponse({ error: "invalid_station" }, { status: 400 });
  }

  try {
    const departures = await stationsService.getDepartures(stationCode);

    return jsonResponse(departures, {
      cacheControl:
        "public, max-age=5, s-maxage=5, stale-while-revalidate=10",
    });
  } catch (error) {
    return errorResponse(error);
  }
}
