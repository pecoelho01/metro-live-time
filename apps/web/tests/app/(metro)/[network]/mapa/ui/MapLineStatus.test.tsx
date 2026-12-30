/** @vitest-environment jsdom */

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MapLineStatus } from "@/app/(metro)/[network]/mapa/ui/MapLineStatus";

const status = vi.hoisted(() => ({ lines: [] as { line: string; value: string }[], loading: false, error: false }));

vi.mock("@/app/(metro)/[network]/ui/NetworkStatusProvider", () => ({ useNetworkStatus: () => status }));

describe("MapLineStatus", () => {
  afterEach(cleanup);

  it("mantém a região de estado sem lista quando não há avisos", () => {
    status.lines = [{ line: "Verde", value: "Ok" }];

    render(<MapLineStatus />);

    expect(screen.getByRole("status").textContent).toBe("");
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("mostra o estado e as linhas em texto", () => {
    status.lines = [{ line: "Verde", value: "Circulação interrompida" }];

    render(<MapLineStatus />);

    const notice = screen.getByRole("listitem");
    expect(notice.querySelector("strong")?.textContent).toBe("Circulação interrompida");
    expect(notice.querySelector("span")?.textContent).toBe("Linha Verde");
  });
});
