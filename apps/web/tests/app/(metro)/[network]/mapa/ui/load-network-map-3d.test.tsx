// @vitest-environment jsdom

import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loadNetworkMap3D } from "@/app/(metro)/[network]/mapa/ui/load-network-map-3d";

vi.mock("@/app/(metro)/[network]/mapa/ui/NetworkMap3D", () => {
  throw new Error("Falha ao descarregar o código do mapa 3D");
});

afterEach(cleanup);

describe("código do mapa 3D", () => {
  it("pede o diagrama quando não se consegue descarregar", async () => {
    const onUnavailable = vi.fn();
    const Fallback = await loadNetworkMap3D() as (props: { onUnavailable: (canRecover: boolean) => void }) => null;

    render(<Fallback onUnavailable={onUnavailable} />);

    expect(onUnavailable).toHaveBeenCalledExactlyOnceWith(false);
  });
});
