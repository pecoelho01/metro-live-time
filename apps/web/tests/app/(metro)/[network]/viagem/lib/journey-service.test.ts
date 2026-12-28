import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createJourney,
  resolveDestination,
} from "@/app/(metro)/[network]/viagem/lib/journey-service";
import {
  createStationSuggestion,
  findStation,
} from "@/app/(metro)/[network]/viagem/lib/journey-search";
import { getNetworkById } from "@/app/lib/metro/config";

describe("resolução local do planeador de viagens", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("resolve a estação de origem ignorando espaços exteriores", () => {
    const network = getNetworkById("lisbon");

    expect(findStation("  odÍVELAS  ", network)?.name).toBe("Odivelas");
  });

  it("resolve o destino de Lisboa localmente sem chamar a geocodificação", async () => {
    const network = getNetworkById("lisbon");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const destination = await resolveDestination("  ODIVELAS  ", null, network);

    expect(destination).toMatchObject({ type: "station", label: "Odivelas", stationCode: "OD" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("resolve o destino do Porto localmente sem chamar a geocodificação", async () => {
    const network = getNetworkById("porto");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const destination = await resolveDestination("  MERCADO  ", null, network);

    expect(destination).toMatchObject({ type: "station", label: "Mercado" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("mantém a sugestão selecionada quando só diferem os espaços exteriores", async () => {
    const network = getNetworkById("lisbon");
    const station = network.stations.find(({ code }) => code === "OD")!;
    const selection = createStationSuggestion(station, network)!;
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const destination = await resolveDestination("  odÍVELAS  ", selection, network);

    expect(destination).toBe(selection);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("exige a seleção de um local remoto antes de calcular a viagem", async () => {
    const network = getNetworkById("lisbon");

    await expect(resolveDestination("ISCTE", null, network)).rejects.toMatchObject({
      code: "destination_not_selected",
    });
  });

  it("usa a localidade Google para escolher a interface de transporte", async () => {
    const network = getNetworkById("lisbon");
    const origin = network.stations.find(({ code }) => code === "SA")!;
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("[]")));

    const journey = await createJourney(
      origin,
      {
        type: "place",
        label: "Palácio Nacional da Pena",
        name: "Palácio Nacional da Pena",
        secondaryLabel: "Sintra, Portugal",
        placeType: "tourist_attraction",
        source: "google",
        placeId: "ChIJ-valid-place-id",
        coordinates: [38.7876, -9.3906],
      },
      network,
    );

    expect(journey.destination.code).toBe("RB");
    expect(journey.fullTransitOnly).not.toBe(true);
    expect(journey.transportInterface?.connection).toBe("estação ferroviária e autocarros metropolitanos");
  });
});

describe("ligação a apanhar depois do metro", () => {
  const lisbon = getNetworkById("lisbon");

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function lisbonStation(code: string) {
    return lisbon.stations.find((station) => station.code === code)!;
  }

  function place(label: string, coordinates: [number, number], secondaryLabel = "Portugal") {
    return {
      type: "place" as const,
      label,
      name: label,
      secondaryLabel,
      placeType: "transit_station",
      source: "google" as const,
      coordinates,
    };
  }

  function stubExits(exits: unknown[]) {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify(exits))));
  }

  it("indica o terminal fluvial para Cacilhas, depois do troço de metro", async () => {
    stubExits([]);

    const journey = await createJourney(lisbonStation("MP"), place("Cacilhas", [38.6877, -9.1485]), lisbon);

    expect(journey.destination.code).toBe("CS");
    expect(journey.segments.length).toBeGreaterThan(0);
    expect(journey.transportInterface?.connection).toBe("terminal fluvial");
  });

  it("indica a estação ferroviária para Cascais quando a origem já é a interface", async () => {
    stubExits([]);

    const journey = await createJourney(lisbonStation("CS"), place("Cascais", [38.6968, -9.4215]), lisbon);

    expect(journey.segments).toEqual([]);
    expect(journey.transportInterface?.connection).toBe("estação ferroviária");
  });

  it.each([
    { label: "Sesimbra", coordinates: [38.4445, -9.1015], stationCode: "JZ", connection: "terminal rodoviário de Sete Rios" },
    { label: "Alverca", coordinates: [38.8966, -9.0387], stationCode: "OR", connection: "estação ferroviária do Oriente" },
  ])("aplica a regra de ligação para $label", async ({ label, coordinates, stationCode, connection }) => {
    stubExits([]);

    const [latitude, longitude] = coordinates;
    const journey = await createJourney(lisbonStation("MP"), place(label, [latitude, longitude]), lisbon);

    expect(journey.destination.code).toBe(stationCode);
    expect(journey.transportInterface?.connection).toBe(connection);
  });

  it("recomenda a saída mais perto da interface e não do destino", async () => {
    stubExits([
      { label: "Virada para o destino", latitude: 38.7, longitude: -9.147 },
      { label: "Junto ao terminal", latitude: 38.70525, longitude: -9.14418 },
    ]);

    const journey = await createJourney(lisbonStation("MP"), place("Cacilhas", [38.6877, -9.1485]), lisbon);

    expect(journey.recommendedExit?.label).toBe("Junto ao terminal");
  });

  it("não indica ligações de Lisboa no Porto", async () => {
    stubExits([]);
    const porto = getNetworkById("porto");

    const journey = await createJourney(porto.stations[0], place("Cacilhas", [38.6877, -9.1485], "Sintra"), porto);

    expect(journey.fullTransitOnly).toBe(true);
    expect(journey.transportInterface).toBeUndefined();
  });

  it("não indica ligações numa viagem só de metro", async () => {
    stubExits([]);
    const destination = createStationSuggestion(lisbonStation("OD"), lisbon)!;

    const journey = await createJourney(lisbonStation("MP"), { ...destination, coordinates: destination.coordinates! }, lisbon);

    expect(journey.transportInterface).toBeUndefined();
  });
});
