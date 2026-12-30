import { hasValidCronSecret } from "@/server/features/service-status/service-status-auth.service";
import { checkServices } from "@/server/features/service-status/service-status-checks.service";
import { errorResponse, jsonResponse } from "@/server/http";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function POST(request: Request): Promise<Response> {
  if (!hasValidCronSecret(request)) {
    return jsonResponse({ error: "unauthorized" }, { status: 401 });
  }

  try {
    return jsonResponse({ recorded: await checkServices() });
  } catch (error) {
    return errorResponse(error);
  }
}
