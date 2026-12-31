// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { DepartureCards } from "@/app/(metro)/[network]/home/ui/DepartureCards";
import { getNetworkById } from "@/app/lib/metro/config";

const network = getNetworkById("lisbon");
const [station] = network.stations;

afterEach(() => cleanup());

describe("cartões de partidas com o metro encerrado", () => {
  it.each([true, false])("mostra o aviso sem esqueleto (a carregar: %s)", (loading) => {
    render(<DepartureCards groups={[]} station={station} network={network} loading={loading} isClosed />);

    expect(screen.getByText("Metro encerrado.")).toBeTruthy();
    expect(screen.queryByRole("status", { name: "A consultar os próximos metros" })).toBeNull();
  });

  it("mostra o esqueleto no primeiro carregamento com o metro aberto", () => {
    render(<DepartureCards groups={[]} station={station} network={network} loading isClosed={false} />);

    expect(screen.getByRole("status", { name: "A consultar os próximos metros" })).toBeTruthy();
    expect(screen.queryByText("Metro encerrado.")).toBeNull();
  });
});
