import { describe, expect, it } from "vitest";
import {
  liveTrainIdFromLink,
  liveTrainPosition,
  liveTrainsFromPayload,
} from "@/app/(metro)/[network]/mapa/lib/live-map";
import { createMapProjection } from "@/app/(metro)/[network]/mapa/lib/map-projection";
import { getNetworkById } from "@/app/lib/metro/config";
import fullNetworkWaiting from "../../../../../e2e/fixtures/data/lisboa/waiting-rede-completa.json";

describe("mapa em tempo real", () => {
  const network = getNetworkById("lisbon");
  const fetchedAt = new Date("2026-07-24T18:00:00Z").getTime();
  const payload = {
    resposta: [
      {
        stop_id: "MP",
        comboio: "1B",
        tempoChegada1: 89,
        comboio2: "2B",
        tempoChegada2: 400,
        destino: "45",
      },
      {
        stop_id: "PI",
        comboio: "1B",
        tempoChegada1: 200,
        destino: "45",
      },
    ],
  };

  it("agrupa previsões do mesmo comboio e inclui previsões seguintes", () => {
    const trains = liveTrainsFromPayload(payload, network, { fetchedAt });

    expect(trains).toHaveLength(2);
    expect(trains[0]).toMatchObject({
      id: "Amarela|1B",
      stationCode: "MP",
      anchorStationIndex: 11,
      directionSign: -1,
      seconds: 89,
    });
    expect(trains[1].vehicleId).toBe("2B");
  });

  it("interpola a posição do comboio entre estações", () => {
    const [train] = liveTrainsFromPayload(payload, network, { fetchedAt });
    const projection = createMapProjection(network);
    const beforeArrival = liveTrainPosition(train, projection.points, fetchedAt);
    const afterDeparture = liveTrainPosition(
      train,
      projection.points,
      train.anchorArrivalAt + 30_000,
    );

    expect(beforeArrival).toMatchObject({ nextStationCode: "MP", stopped: false });
    expect(afterDeparture).toMatchObject({ nextStationCode: "PI", stopped: false });
    expect(afterDeparture?.x).not.toBe(beforeArrival?.x);
    expect(afterDeparture?.y).not.toBe(beforeArrival?.y);
  });

  const currentTripRecord = { stop_id: "MP", linha: "Amarela", destino: "OD", comboio: "1A", tempoChegada1: 30 };
  const returnTripRecord = { stop_id: "SA", linha: "Amarela", destino: "RA", comboio: "1A", tempoChegada1: 700 };

  it.each([
    ["primeiro", [currentTripRecord, returnTripRecord]],
    ["depois", [returnTripRecord, currentTripRecord]],
  ])("de cada veículo fica a viagem atual, com o registo dela %s", (_order, records) => {
    const trains = liveTrainsFromPayload({ resposta: records }, network, { fetchedAt });

    expect(trains).toHaveLength(1);
    expect(trains[0]).toMatchObject({ id: "Amarela|1A", directionSign: -1, stationCode: "MP", seconds: 30 });
  });

  it("o mesmo número de veículo em linhas diferentes são comboios diferentes", () => {
    const blueRecord = { stop_id: "MP", linha: "Azul", destino: "RB", comboio: "1A", tempoChegada1: 60 };

    const trains = liveTrainsFromPayload({ resposta: [currentTripRecord, blueRecord] }, network, { fetchedAt });

    expect(trains.map((train) => train.id)).toEqual(["Azul|1A", "Amarela|1A"]);
  });

  it("numa resposta real não repete veículos", () => {
    const trains = liveTrainsFromPayload(fullNetworkWaiting, network, { fetchedAt });

    expect(trains).toHaveLength(43);
    expect(new Set(trains.map((train) => train.id)).size).toBe(43);
    expect(trains.find((train) => train.vehicleId === "014A")?.direction).toBe("Santa Apolónia");
  });

  it("converte o comboio de um endereço no id usado no mapa", () => {
    expect(liveTrainIdFromLink("Amarela|toward-start|OD|1B")).toBe("Amarela|1B");
    expect(liveTrainIdFromLink("Amarela|toward-end|RA|1B")).toBe("Amarela|1B");
  });

  it.each(["", "Amarela|1B", "Amarela|toward-start|OD|1B|x", "|toward-start|OD|1B", "Amarela|toward-start|OD|"])(
    "ignora um comboio com formato inválido no endereço (%j)",
    (link) => {
      expect(liveTrainIdFromLink(link)).toBe("");
    },
  );
});

describe("previsões da viagem atual", () => {
  const network = getNetworkById("lisbon");
  const fetchedAt = new Date("2026-07-24T18:00:00Z").getTime();

  it("guarda uma previsão por estação, a mais próxima, por ordem da rota", () => {
    const [train] = liveTrainsFromPayload({ resposta: [
      { stop_id: "PI", comboio: "1B", tempoChegada1: 200, destino: "45" },
      { stop_id: "MP", comboio: "1B", tempoChegada1: 89, comboio2: "1B", tempoChegada2: 900, destino: "45" },
    ] }, network, { fetchedAt });

    const route = network.lineRoutes.Amarela;
    expect(train.predictions).toEqual([
      { stationIndex: route.indexOf("PI"), arrivalAt: fetchedAt + 200_000 },
      { stationIndex: route.indexOf("MP"), arrivalAt: fetchedAt + 89_000 },
    ].sort((left, right) => left.stationIndex - right.stationIndex));
  });

  it("não guarda as previsões da viagem de regresso", () => {
    const [train] = liveTrainsFromPayload({ resposta: [
      { stop_id: "MP", linha: "Amarela", destino: "OD", comboio: "1A", tempoChegada1: 60 },
      { stop_id: "PI", linha: "Amarela", destino: "RA", comboio: "1A", tempoChegada1: 900 },
    ] }, network, { fetchedAt });

    expect(train.predictions).toEqual([{ stationIndex: network.lineRoutes.Amarela.indexOf("MP"), arrivalAt: fetchedAt + 60_000 }]);
  });
});
