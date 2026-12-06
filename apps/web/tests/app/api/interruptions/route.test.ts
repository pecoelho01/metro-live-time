import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/interruptions/route";
import { getInterruptionSummary } from "@/server/features/interruptions/interruptions.service";
import { createHttpError } from "@/server/http";

vi.mock("@/server/features/interruptions/interruptions.service", () => ({
  getInterruptionSummary: vi.fn(),
}));

const getInterruptionSummaryMock = vi.mocked(getInterruptionSummary);

describe("Route Handler de interrupções", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("devolve o resumo com cache público curto", async () => {
    const summary = { last24Hours: 1, last7Days: 2, last30Days: 3, lines: {}, updatedAt: null };
    getInterruptionSummaryMock.mockResolvedValue(summary);

    const response = await GET();

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe(
      "public, max-age=90, s-maxage=300, stale-while-revalidate=2700",
    );
    await expect(response.json()).resolves.toEqual(summary);
  });

  it("devolve o estado do erro sem cache", async () => {
    getInterruptionSummaryMock.mockRejectedValue(createHttpError(
      "O histórico global de interrupções ainda não está configurado.",
      503,
      { error: "missing_supabase_config" },
    ));

    const response = await GET();

    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({ error: "missing_supabase_config" });
  });
});
