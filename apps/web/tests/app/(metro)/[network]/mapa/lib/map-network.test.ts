import { describe, expect, it } from "vitest";
import { stationCoordinate } from "@/app/(metro)/[network]/mapa/lib/map-network";

describe("stationCoordinate", () => {
  it("devolve a posição de uma estação conhecida", () => {
    expect(stationCoordinate("AM")).toEqual([expect.any(Number), expect.any(Number)]);
  });

  it.each(["", "XX", "constructor", "toString", "__proto__"])("não devolve posição para o código %j", (code) => {
    expect(stationCoordinate(code)).toBeNull();
  });
});
