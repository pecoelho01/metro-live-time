import { describe, expect, it } from "vitest";
import { getNetworkById, getNetworkBySlug, getNetworks } from "@/app/lib/metro/config";
import { stationFromSlug, stationSlug } from "@/app/lib/metro/routing";

describe("rotas das redes", () => {
  it("lista as redes suportadas para geração estática", () => {
    expect(getNetworks().map(({ slug }) => slug)).toEqual(["lisboa", "porto"]);
  });

  it("gera um slug canónico único para cada estação", () => {
    for (const network of getNetworks()) {
      const stationSlugs = network.stations.map((station) => {
        return stationSlug(station, network);
      });

      expect(new Set(stationSlugs).size).toBe(network.stations.length);
    }
  });

  it("resolve apenas redes suportadas", () => {
    expect(getNetworkBySlug("lisboa")?.id).toBe("lisbon");
    expect(getNetworkBySlug("porto")?.id).toBe("porto");
    expect(getNetworkBySlug("invalida")).toBeNull();
    expect(getNetworkBySlug("toString")).toBeNull();
  });

  it("converte uma estação para slug e volta a encontrá-la", () => {
    const network = getNetworkById("lisbon");
    const station = network.stations.find((item) => item.code === "BC")!;
    const slug = stationSlug(station, network);
    expect(slug).toBe("baixa-chiado");
    expect(stationFromSlug(slug, network)?.code).toBe("BC");
  });

  it.each(getNetworks())("não resolve estações pelo código na rede $slug", (network) => {
    for (const { code } of network.stations) {
      expect(stationFromSlug(code, network), code).toBeNull();
    }
  });
});
