import { describe, expect, it } from "vitest";
import { liveTrainsFromPayload, type LiveTrain } from "@/app/(metro)/[network]/mapa/lib/live-map";
import {
  INITIAL_MAP_SELECTION,
  mapSelectionReducer,
  type LinkedTrain,
  type MapSelection,
  type MapSelectionAction,
} from "@/app/(metro)/[network]/mapa/lib/map-selection";
import { getNetworkById } from "@/app/lib/metro/config";

const network = getNetworkById("lisbon");
const start = new Date("2026-01-15T12:00:00Z").getTime();
const station = network.stations.find((candidate) => candidate.code === "MP") ?? null;
const [train] = liveTrainsFromPayload(
  { resposta: [{ stop_id: "MP", linha: "Amarela", destino: "OD", comboio: "1A", tempoChegada1: 60 }] },
  network,
  { fetchedAt: start },
);
const link: LinkedTrain = { trainId: train.id, station };
const missingLink: LinkedTrain = { trainId: "Amarela|9Z", station };

function response(trains: LiveTrain[], followedLink: LinkedTrain | null, seconds = 0): MapSelectionAction {
  return { type: "response", trains, link: followedLink, options: { now: start + seconds * 1_000, canGlide: true } };
}

function run(actions: MapSelectionAction[]): MapSelection {
  return actions.reduce(mapSelectionReducer, INITIAL_MAP_SELECTION);
}

describe("ligação para um comboio no mapa", () => {
  it("uma falha antes da primeira resposta não conta como resposta", () => {
    const failed = run([{ type: "failure", now: start }]);
    expect(failed.isTrainUnavailable).toBe(false);

    expect(mapSelectionReducer(failed, response([], link, 10)).isTrainUnavailable).toBe(true);
  });

  it("uma ligação nova sem comboio fecha o que estava aberto e avisa", () => {
    const state = run([response([train], link), { type: "restart-link" }]);
    expect(state).toMatchObject({ isTrainUnavailable: false, liveMap: { selectedTrainId: train.id } });

    expect(mapSelectionReducer(state, response([train], missingLink, 10))).toMatchObject({
      isTrainUnavailable: true,
      selectedStation: { code: "MP" },
      liveMap: { selectedTrainId: null },
    });
  });

  it("depois de dispensar o aviso, o comboio que aparece não substitui a estação", () => {
    const state = run([response([], link), { type: "dismiss-notice" }, response([train], link, 10)]);

    expect(state).toMatchObject({ selectedStation: { code: "MP" }, liveMap: { selectedTrainId: null } });
  });
});

describe("circulação encerrada", () => {
  const closed: MapSelectionAction = { type: "closed", now: start + 10_000 };

  it("fecha o comboio seguido sem aviso e mantém a estação aberta", () => {
    expect(run([response([train], link), closed])).toMatchObject({
      isTrainUnavailable: false,
      selectedStation: null,
      liveMap: { trains: [], selectedTrainId: null, lostTrainAt: null, updatedAt: new Date(start + 10_000) },
    });

    expect(run([response([train], null), { type: "select-station", station: station! }, closed]).selectedStation?.code).toBe("MP");
  });

  it("não dá por desaparecido o comboio da ligação e segue-o quando a circulação volta", () => {
    const state = run([closed]);
    expect(state.isTrainUnavailable).toBe(false);

    expect(mapSelectionReducer(state, response([train], link, 20)).liveMap.selectedTrainId).toBe(train.id);
  });
});
