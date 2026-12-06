import { getInterruptionSummary } from "@/server/features/interruptions/interruptions.service";
import { errorResponse, jsonResponse } from "@/server/http";

export async function getInterruptionsController(): Promise<Response> {
  try {
    return jsonResponse(await getInterruptionSummary(), {
      cacheControl: "public, max-age=90, s-maxage=300, stale-while-revalidate=2700",
    });
  } catch (error) {
    return errorResponse(error);
  }
}
