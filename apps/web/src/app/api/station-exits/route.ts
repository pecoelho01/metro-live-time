import { getStationExits } from "@/server/features/station-exits/station-exits.service";
import { errorResponse, jsonResponse } from "@/server/http";

export const runtime = "nodejs";

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  try {
    return jsonResponse(await getStationExits(
      url.searchParams.get("name"),
      url.searchParams.get("code"),
      url.searchParams.get("lat"),
      url.searchParams.get("lon"),
    ));
  } catch (error) {
    return errorResponse(error);
  }
}
