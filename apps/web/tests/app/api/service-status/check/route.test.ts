import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/service-status/check/route";
import { checkServices } from "@/server/features/service-status/service-status-checks.service";
import { createServiceStatusUnavailableError } from "@/server/features/service-status/service-status.gateway";

vi.mock("@/server/features/service-status/service-status-checks.service", () => ({
  checkServices: vi.fn(),
}));

const SECRET = "s".repeat(32);
const checkServicesMock = vi.mocked(checkServices);

function requestCheck(secret: string) {
  const headers = { "x-cron-secret": secret };
  return POST(new Request("https://app.test/api/service-status/check", { method: "POST", headers }));
}

describe("Route Handler da medição das fontes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("SERVICE_STATUS_CRON_SECRET", SECRET);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("responde 401 a um segredo errado sem medir", async () => {
    const response = await requestCheck("errado");

    expect(response.status).toBe(401);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({ error: "unauthorized" });
    expect(checkServicesMock).not.toHaveBeenCalled();
  });

  it("devolve o número de medições gravadas sem cache", async () => {
    checkServicesMock.mockResolvedValue(3);

    const response = await requestCheck(SECRET);

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({ recorded: 3 });
  });

  it("devolve o erro da gravação sem cache", async () => {
    checkServicesMock.mockRejectedValue(createServiceStatusUnavailableError());

    const response = await requestCheck(SECRET);

    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    await expect(response.json()).resolves.toMatchObject({ error: "service_status_unavailable" });
  });
});
