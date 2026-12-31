import { serviceStatusService } from "@/server/features/service-status/service-status.service";
import { errorResponse, jsonResponse } from "@/server/http";

export const runtime = "nodejs";

export async function GET(): Promise<Response> {
  try {
    return jsonResponse(await serviceStatusService.getStatus(), {
      cacheControl: "public, max-age=60, s-maxage=60, stale-while-revalidate=60",
    });
  } catch (error) {
    return errorResponse(error);
  }
}
