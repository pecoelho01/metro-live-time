import { beforeEach, describe, expect, it, vi } from "vitest";
import { LineStatusGateway } from "@/server/features/line-status/line-status.gateway";
import { fetchJson } from "@/server/http";
import type { MetroApiClient } from "@/server/shared/metro-api/metro-api.client";

vi.mock("@/server/http", () => ({ fetchJson: vi.fn() }));

const get = vi.fn();
const gateway = new LineStatusGateway({ get } as unknown as MetroApiClient);

describe("gateway do estado das linhas", () => {
  beforeEach(() => {
    vi.mocked(fetchJson).mockReset();
    get.mockReset();
  });

  it("consulta a fonte principal com um prazo de 4 s", async () => {
    await gateway.fetchStatus();

    expect(fetchJson).toHaveBeenCalledWith(
      "https://app.metrolisboa.pt/status/getLinhas.php",
      { headers: { accept: "application/json" }, timeout: 4_000 },
    );
  });

  it("consulta a alternativa na API do Metro com um prazo de 4 s", async () => {
    await gateway.fetchAlternativeStatus();

    expect(get).toHaveBeenCalledWith("estadoLinha/todos", { timeout: 4_000 });
    expect(fetchJson).not.toHaveBeenCalled();
  });
});
