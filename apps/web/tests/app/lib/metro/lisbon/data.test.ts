import { describe, expect, it } from "vitest";
import { destinationNames, lisbonLineRoutes, lisbonStations } from "@/app/lib/metro/lisbon/data";

function stationNames(codes: string[]) {
  return codes.map((code) => lisbonStations.find((station) => station.code === code)?.name);
}

describe("ordem das estações de Lisboa", () => {
  it("a Linha Azul vai da Reboleira a Santa Apolónia pela ordem real", () => {
    expect(stationNames(lisbonLineRoutes.Azul)).toEqual([
      "Reboleira", "Amadora Este", "Alfornelos", "Pontinha", "Carnide", "Colégio Militar / Luz",
      "Alto dos Moinhos", "Laranjeiras", "Jardim Zoológico", "Praça de Espanha", "São Sebastião", "Parque",
      "Marquês de Pombal", "Avenida", "Restauradores", "Baixa-Chiado", "Terreiro do Paço", "Santa Apolónia",
    ]);
  });

  it("a Linha Vermelha vai do Aeroporto a São Sebastião pela ordem real", () => {
    expect(stationNames(lisbonLineRoutes.Vermelha)).toEqual([
      "Aeroporto", "Encarnação", "Moscavide", "Oriente", "Cabo Ruivo", "Olivais", "Chelas", "Bela Vista",
      "Olaias", "Alameda", "Saldanha", "São Sebastião",
    ]);
  });
});

describe("destinos da API de Lisboa", () => {
  it("têm o nome exato de uma estação, para o sentido do comboio ser reconhecido", () => {
    const names = lisbonStations.map((station) => station.name);

    expect(Object.values(destinationNames).filter((name) => !names.includes(name))).toEqual([]);
  });
});
