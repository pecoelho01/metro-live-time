import { hasValidSession } from "@/server/features/admin/admin-auth.service";
import { getAdminHealth } from "@/server/features/admin/admin-health.service";
import { errorResponse, jsonResponse } from "@/server/http";

export const runtime = "nodejs";

export async function GET(request: Request): Promise<Response> {
  if (!hasValidSession(request)) {
    return jsonResponse({ error: "authentication_required" }, { status: 401 });
  }

  try {
    return jsonResponse(await getAdminHealth());
  } catch (error) {
    return errorResponse(error);
  }
}
