import { describe, expect, it } from "vitest";
import { chooseMarkerTarget, type MarkerCandidate } from "@/app/(metro)/[network]/mapa/lib/marker-target";

const train = { kind: "train", distance: 2, name: "comboio" } as const;
const station = { kind: "station", distance: 10, name: "estação" } as const;

function chosenName(candidates: Array<MarkerCandidate & { name: string }>, isZoomedOut: boolean) {
  return chooseMarkerTarget(candidates, isZoomedOut)?.name;
}

describe("alvo de um toque no mapa", () => {
  it("ao longe, uma estação a 14 px ganha a um comboio mais próximo", () => {
    expect(chosenName([train, { ...station, distance: 14 }], true)).toBe("estação");
  });

  it("ao longe, entre estações próximas ganha a mais próxima", () => {
    expect(chosenName([train, station, { ...station, distance: 4, name: "outra" }], true)).toBe("outra");
  });

  it("ao longe, sem estações a 14 px ganha o alvo mais próximo", () => {
    expect(chosenName([train, { ...station, distance: 15 }], true)).toBe("comboio");
  });

  it("ao perto, ganha sempre o alvo mais próximo", () => {
    expect(chosenName([station, train], false)).toBe("comboio");
  });

  it("em empate, ganha a estação e depois o que está por cima", () => {
    expect(chosenName([train, { ...station, distance: 2 }], false)).toBe("estação");
    expect(chosenName([train, { ...train, name: "de baixo" }], false)).toBe("comboio");
  });

  it("sem candidatos não escolhe nada", () => {
    expect(chooseMarkerTarget([], true)).toBeNull();
  });
});
