import { describe, expect, it } from "vitest";
import {
  mapOpenStreetMapExits,
  parseCatalogStationExits,
} from "@/server/features/station-exits/station-exits.mapper";

describe("mapeamento das saídas das estações", () => {
  it("lê as saídas do catálogo, descodificando o nome e marcando elevadores", () => {
    const html = `
      <ul class="exit-list">
        <li class="exit lift"><a href="https://maps.example/?query=38.7001,-9.1002">Av. Almirante Reis &amp; Rua A</a></li>
        <li class="exit"><a href="https://maps.example/?query=38.7003,-9.1004">Saída Sul</a></li>
      </ul>
    `;

    expect(parseCatalogStationExits(html, "am")).toEqual([
      {
        id: "am-0-38.7001--9.1002",
        latitude: 38.7001,
        longitude: -9.1002,
        label: "Av. Almirante Reis & Rua A",
        ref: "",
        wheelchair: "yes",
        elevator: true,
        source: "station-signage",
      },
      expect.objectContaining({ label: "Saída Sul", wheelchair: "", elevator: false }),
    ]);
  });

  it("mapeia elevadores e acessibilidade do OpenStreetMap só para a estação pedida", () => {
    const exits = mapOpenStreetMapExits({
      elements: [
        { id: 1, lat: 38.7, lon: -9.1, tags: { name: "Alameda", highway: "elevator", wheelchair: "yes" } },
        { id: 2, lat: 38.71, lon: -9.11, tags: { name: "alameda", ref: "B" } },
        { id: 3, lat: 38.72, lon: -9.12, tags: { name: "Arroios" } },
      ],
    }, "Alameda");

    expect(exits).toEqual([
      expect.objectContaining({ id: 1, elevator: true, wheelchair: "yes", source: "openstreetmap" }),
      expect.objectContaining({ id: 2, elevator: false, wheelchair: "", ref: "B" }),
    ]);
  });

  it.each([
    ["null", null],
    ["um texto", "inválido"],
    ["sem identificador", { lat: 38.7, lon: -9.1, tags: { name: "Alameda" } }],
    ["sem coordenadas", { id: 1, tags: { name: "Alameda" } }],
    ["com coordenadas a null", { id: 1, lat: null, lon: null, tags: { name: "Alameda" } }],
    ["com tags inválidas", { id: 1, lat: 38.7, lon: -9.1, tags: null }],
  ])("ignora um elemento inválido do OpenStreetMap (%s) e mantém os restantes", (_label, invalidElement) => {
    const validElement = { id: 2, lat: 38.71, lon: -9.11, tags: { name: "Alameda" } };

    const exits = mapOpenStreetMapExits({ elements: [invalidElement, validElement] }, "Alameda");

    expect(exits).toEqual([expect.objectContaining({ id: 2 })]);
  });
});
