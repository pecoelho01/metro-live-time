import { lineStatusService } from "@/server/features/line-status/line-status.service";
import { errorResponse, jsonResponse } from "@/server/http";

export const runtime = "nodejs";

export async function GET(): Promise<Response> {
  try {
    const status = await lineStatusService.getStatus();

    return jsonResponse(status, {
      cacheControl:
        "public, max-age=15, s-maxage=15, stale-while-revalidate=30",
    });
  } catch (error) {
    return errorResponse(error);
  }
}
