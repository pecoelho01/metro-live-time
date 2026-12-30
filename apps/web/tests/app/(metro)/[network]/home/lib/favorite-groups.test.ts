import { describe, expect, it } from "vitest";
import { migrateFavoriteGroups, parseFavoriteGroups } from "@/app/(metro)/[network]/home/lib/favorite-groups";
import type { NetworkConfig } from "@/app/lib/metro/types";

const network = {
  stations: [{ code: "A", name: "A", lines: [] }, { code: "B", name: "B", lines: [] }],
} as unknown as NetworkConfig;

describe("favorite groups", () => {
  it("migrates the flat favorite format without losing valid stations", () => {
    expect(migrateFavoriteGroups(null, ["A", "unknown", "A"], network).groups).toEqual([{
      id: "my-favorites", name: "Os meus favoritos", stationCodes: ["A"],
    }]);
  });

  it("allows the same station in several groups and removes invalid codes", () => {
    const document = parseFavoriteGroups({ version: 1, groups: [
      { id: "home", name: "Casa", stationCodes: ["A", "B"] },
      { id: "work", name: "Trabalho", stationCodes: ["A", "C"] },
    ] }, network);
    expect(document?.groups
      .filter((group) => group.id !== "my-favorites")
      .map((group) => group.stationCodes)).toEqual([["A", "B"], ["A"]]);
  });

  it("preserves standalone favorites in the grouped format", () => {
    const document = parseFavoriteGroups({ version: 1, groups: [], ungroupedStationCodes: ["B"] }, network);
    expect(document?.ungroupedStationCodes).toEqual([]);
    expect(document?.groups).toEqual([{
      id: "my-favorites", name: "Os meus favoritos", stationCodes: ["B"], stationDirections: {},
    }]);
  });

  it("migrates standalone favorites into the default group while preserving custom groups", () => {
    const document = parseFavoriteGroups({
      version: 1,
      groups: [{ id: "home", name: "Casa", stationCodes: ["A"] }],
      ungroupedStationCodes: ["B"],
      ungroupedStationDirections: { B: "Verde toward-end" },
    }, network);

    expect(document?.groups.find((group) => group.id === "my-favorites")).toEqual({
      id: "my-favorites", name: "Os meus favoritos", stationCodes: ["B"],
      stationDirections: { B: "Verde toward-end" },
    });
    expect(document?.groups.find((group) => group.id === "home")).toEqual({
      id: "home", name: "Casa", stationCodes: ["A"], stationDirections: {},
    });
    expect(document?.ungroupedStationCodes).toEqual([]);
  });

  it("preserves an autonomous association that overlaps the default group", () => {
    const value = {
      version: 1,
      groups: [{ id: "my-favorites", name: "Os meus favoritos", stationCodes: ["A"], stationDirections: { A: "Amarela toward-start" } }],
      ungroupedStationCodes: ["A", "B"],
      ungroupedStationDirections: { A: "Amarela toward-end", B: "Verde toward-end" },
    };

    const document = parseFavoriteGroups(value, network);
    expect(document?.groups).toEqual([
      {
        id: "my-favorites", name: "Os meus favoritos", stationCodes: ["A", "B"],
        stationDirections: { A: "Amarela toward-start", B: "Verde toward-end" },
      },
      {
        id: "favoritos-autonomos-sobrepostos", name: "Favoritos autónomos sobrepostos", stationCodes: ["A"],
        stationDirections: { A: "Amarela toward-end" },
      },
    ]);
    expect(parseFavoriteGroups(document, network)).toEqual(document);
  });

  it("migrates directions from standalone favorites into the default group", () => {
    const document = parseFavoriteGroups({
      version: 1,
      groups: [],
      ungroupedStationCodes: ["B"],
      ungroupedStationDirections: { A: "Amarela toward-start", B: "Verde toward-end" },
    }, network);

    expect(document?.ungroupedStationDirections).toEqual({});
    expect(document?.groups.find((group) => group.id === "my-favorites")?.stationDirections).toEqual({
      B: "Verde toward-end",
    });
  });

  it("preserves the selected direction for a station", () => {
    const document = parseFavoriteGroups({ version: 1, groups: [{
      id: "home", name: "Casa", stationCodes: ["A"], stationDirections: { A: "Vermelha-Aeroporto" },
    }], ungroupedStationCodes: [], ungroupedStationDirections: {} }, network);
    expect(document?.groups.find((group) => group.id === "home")?.stationDirections).toEqual({ A: "Vermelha-Aeroporto" });
  });

  it("preserves different directions for the same station in different groups", () => {
    const document = parseFavoriteGroups({ version: 1, groups: [
      { id: "home", name: "Casa", stationCodes: ["A"], stationDirections: { A: "Amarela toward-start" } },
      { id: "faculty", name: "Faculdade", stationCodes: ["A"], stationDirections: { A: "Amarela toward-end" } },
    ] }, network);

    expect(document?.groups
      .filter((group) => group.id !== "my-favorites")
      .map((group) => group.stationDirections)).toEqual([
      { A: "Amarela toward-start" },
      { A: "Amarela toward-end" },
    ]);
  });
});

describe("aspeto e ordem dos grupos", () => {
  const home = { id: "home", name: "Casa", stationCodes: ["A"] };

  it("preserva o ícone, a cor e a posição do grupo por defeito", () => {
    const stored = { version: 1, groups: [
      { ...home, icon: "home", color: "pink" },
      { id: "my-favorites", name: "Outro nome", stationCodes: ["B"], icon: "gym", color: "slate" },
    ] };

    const groups = parseFavoriteGroups(stored, network)?.groups;

    expect(groups?.map((group) => group.id)).toEqual(["home", "my-favorites"]);
    expect(groups?.[0]).toMatchObject({ icon: "home", color: "pink" });
    expect(groups?.[1]).toMatchObject({ name: "Os meus favoritos", stationCodes: ["B"], icon: "gym", color: "slate" });
  });

  it.each([
    { icon: "rocket", color: "#ff0000" },
    { icon: 3, color: null },
    { icon: { id: "home" }, color: ["pink"] },
  ])("ignora um aspeto inválido sem descartar o grupo (%j)", (appearance) => {
    const groups = parseFavoriteGroups({ version: 1, groups: [{ ...home, ...appearance }] }, network)?.groups;

    expect(groups?.[1]).toEqual({ ...home, stationDirections: {} });
  });

  it("cria o grupo por defeito em primeiro quando não existe", () => {
    const groups = parseFavoriteGroups({ version: 1, groups: [home] }, network)?.groups;

    expect(groups?.map((group) => group.id)).toEqual(["my-favorites", "home"]);
  });

  it("fica com o primeiro grupo por defeito quando há duplicados", () => {
    const defaultGroup = { id: "my-favorites", name: "Os meus favoritos" };
    const groups = parseFavoriteGroups({ version: 1, groups: [
      home,
      { ...defaultGroup, stationCodes: ["A"] },
      { ...defaultGroup, stationCodes: ["B"] },
    ] }, network)?.groups;

    expect(groups?.map((group) => group.stationCodes)).toEqual([["A"], ["A"]]);
    expect(groups?.map((group) => group.id)).toEqual(["home", "my-favorites"]);
  });
});
