import { describe, expect, it } from "vitest";
import {
  liveTrainPosition,
  liveTrainProgress,
  liveTrainRoutePosition,
  liveTrainsFromPayload,
  liveTrainTrackPosition,
} from "@/app/(metro)/[network]/mapa/lib/live-map";
import {
  EMPTY_LIVE_MAP_STATE,
  expireLiveMap,
  updateLiveMap,
  type LiveMapState,
} from "@/app/(metro)/[network]/mapa/lib/live-train-tracking";
import { lisbonTracks } from "@/app/(metro)/[network]/mapa/lib/map-network";
import { createMapProjection } from "@/app/(metro)/[network]/mapa/lib/map-projection";
import { getNetworkById } from "@/app/lib/metro/config";

const network = getNetworkById("lisbon");
const START = new Date("2026-01-15T12:00:00Z").getTime();
const TRAIN_ID = "Amarela|1A";

/** Estação, destino e segundos até à chegada. */
type Prediction = [string, string, number];

interface Response {
  /** Segundos desde a primeira resposta. */
  second: number;
  /** Sem previsão, o comboio falta nessa resposta. */
  prediction?: Prediction;
  canGlide?: boolean;
}

function at(second: number) {
  return START + second * 1_000;
}

function trainsFrom(prediction: Prediction | undefined, second: number, line = "Amarela", vehicleId = "1A") {
  const records = prediction
    ? [{ stop_id: prediction[0], destino: prediction[1], tempoChegada1: prediction[2], linha: line, comboio: vehicleId }]
    : [];
  return liveTrainsFromPayload({ resposta: records }, network, { fetchedAt: at(second) });
}

function respond(state: LiveMapState, { second, prediction, canGlide = true }: Response) {
  return updateLiveMap(state, trainsFrom(prediction, second), { now: at(second), canGlide });
}

function firstResponse(prediction: Prediction): LiveMapState {
  return { ...respond(EMPTY_LIVE_MAP_STATE, { second: 0, prediction }), selectedTrainId: TRAIN_ID };
}

/** Respostas de 10 em 10 s, de `from` a `to` inclusive. */
function respondEvery(state: LiveMapState, from: number, to: number, predictionAt: (second: number) => Prediction | undefined) {
  let nextState = state;
  for (let second = from; second <= to; second += 10) {
    nextState = respond(nextState, { second, prediction: predictionAt(second) });
  }
  return nextState;
}

function shownTrain(state: LiveMapState) {
  const [train] = state.trains;
  if (!train) throw new Error("Comboio em falta");
  return train;
}

function shownPosition(state: LiveMapState, second: number) {
  const position = liveTrainRoutePosition(shownTrain(state), at(second));
  if (position === null) throw new Error("Comboio sem posição");
  return position;
}

/** Posições entre duas respostas, com 10 amostras por segundo. */
function positionsBetween(state: LiveMapState, from: number, to: number) {
  return Array.from({ length: (to - from) * 10 + 1 }, (_value, index) => shownPosition(state, from + index / 10));
}

function largestStep(positions: number[]) {
  return Math.max(...positions.slice(1).map((position, index) => Math.abs(position - positions[index])));
}

describe("último troço", () => {
  const returnTrip = (second: number): Prediction => ["OD", "RA", 320 - second];

  function arrivingAtSenhorRoubado() {
    const state = firstResponse(["SR", "OD", 10]);
    return respond(state, { second: 10, prediction: ["SR", "OD", 0] });
  }

  it("avança até ao terminal sem saltar e só então inverte", () => {
    let state = arrivingAtSenhorRoubado();
    const positions: number[] = [];

    for (let second = 20; second <= 130; second += 10) {
      state = respond(state, { second, prediction: returnTrip(second) });
      expect(shownTrain(state).directionSign).toBe(-1);
      positions.push(...positionsBetween(state, second, second + 10));
    }

    expect(positions[0]).toBe(1);
    expect(positions.at(-1)).toBe(0);
    expect(largestStep(positions)).toBeLessThan(0.01);

    state = respond(state, { second: 140, prediction: returnTrip(140) });
    expect(shownTrain(state).directionSign).toBe(1);
    expect(shownPosition(state, 140)).toBe(0);
  });

  it("uma contagem iniciada antes do último troço não inverte antes do terminal", () => {
    let state = respondEvery(firstResponse(["SR", "OD", 30]), 10, 70, returnTrip);
    expect(shownTrain(state)).toMatchObject({ directionSign: -1, oppositeSince: at(10) });

    state = respondEvery(state, 80, 150, returnTrip);
    expect(shownTrain(state).directionSign).toBe(-1);
    state = respond(state, { second: 160, prediction: returnTrip(160) });

    expect(shownTrain(state).directionSign).toBe(1);
  });

  it("um deslize no terminal não sai da rota com o relógio da animação atrasado", () => {
    let state = respondEvery(arrivingAtSenhorRoubado(), 20, 130, returnTrip);
    state = respond(state, { second: 140, prediction: ["SR", "RA", 60] });

    expect(shownTrain(state).correction).toMatchObject({ kind: "glide" });
    expect(shownPosition(state, 139.8)).toBe(0);
    expect(liveTrainPosition(shownTrain(state), createMapProjection(network).points, at(139.8))).not.toBeNull();
  });

  it("sem viagem de regresso nos dados, chega ao terminal e só sai 30 s depois", () => {
    const state = respondEvery(arrivingAtSenhorRoubado(), 20, 150, () => undefined);

    expect(shownPosition(state, 150)).toBe(0);
    expect(respond(state, { second: 160 }).trains).toEqual([]);
  });
});

describe("inversão a meio da linha", () => {
  const oppositeTrip: Prediction = ["PI", "RA", 30];

  it("uma primeira resposta errada é corrigida aos 70 s, com um salto direto", () => {
    const state = respondEvery(firstResponse(["MP", "OD", 60]), 10, 60, () => oppositeTrip);
    expect(shownTrain(state).directionSign).toBe(-1);

    const corrected = respond(state, { second: 70, prediction: oppositeTrip });

    expect(shownTrain(corrected)).toMatchObject({ directionSign: 1, correction: null, oppositeSince: null });
  });

  it("uma inversão falsa durante 50 s nunca muda o sentido e reinicia a contagem", () => {
    let state = firstResponse(["MP", "OD", 60]);

    for (let second = 10; second <= 130; second += 10) {
      const prediction: Prediction = second === 70 ? ["MP", "OD", 0] : oppositeTrip;
      state = respond(state, { second, prediction });
      expect(shownTrain(state).directionSign).toBe(-1);
    }
  });
});

describe("comboio em falta nos dados", () => {
  const prediction: Prediction = ["MP", "OD", 60];

  it("fica durante 20 s de falta e volta a ter dados", () => {
    const state = respondEvery(firstResponse(prediction), 10, 20, () => undefined);
    expect(shownTrain(state)).toMatchObject({ id: TRAIN_ID, missingSince: at(10) });

    const returned = respond(state, { second: 30, prediction: ["MP", "OD", 30] });

    expect(shownTrain(returned)).toMatchObject({ id: TRAIN_ID, missingSince: null });
    expect(returned).toMatchObject({ selectedTrainId: TRAIN_ID, lostTrainAt: null });
  });

  it("sai do mapa e fecha a seleção ao fim de 30 s", () => {
    const state = respondEvery(firstResponse(prediction), 10, 30, () => undefined);
    expect(state.trains).toHaveLength(1);

    const removed = respond(state, { second: 40 });

    expect(removed).toMatchObject({ trains: [], selectedTrainId: null, lostTrainAt: at(40) });
  });

  it("fica no fim da lista", () => {
    const state = firstResponse(prediction);

    const next = updateLiveMap(state, trainsFrom(["MP", "OD", 30], 10, "Amarela", "2A"), { now: at(10), canGlide: true });

    expect(next.trains.map((train) => train.vehicleId)).toEqual(["2A", "1A"]);
    expect(state.trains[0].missingSince).toBeNull();
  });

  it("se voltar no sentido contrário, segue a regra dos 60 s", () => {
    const missing = respond(firstResponse(prediction), { second: 10 });
    const state = respondEvery(missing, 20, 70, () => ["PI", "RA", 30]);
    expect(shownTrain(state)).toMatchObject({ directionSign: -1, missingSince: null });

    const reversed = respond(state, { second: 80, prediction: ["PI", "RA", 30] });

    expect(shownTrain(reversed).directionSign).toBe(1);
  });
});

describe("correção da posição", () => {
  /** Entre Picoas e Marquês de Pombal, a caminho do Rato: ao fim de 10 s, a resposta indica `seconds` em vez de `initialSeconds - 10`. */
  function corrected(initialSeconds: number, seconds: number, canGlide = true) {
    const state = firstResponse(["MP", "RA", initialSeconds]);
    const shown = shownPosition(state, 10);
    return { shown, state: respond(state, { second: 10, prediction: ["MP", "RA", seconds], canGlide }) };
  }

  it("um recuo de 0,1 estações espera sem nunca andar para trás", () => {
    const { shown, state } = corrected(60, 60.5);

    const positions = positionsBetween(state, 10, 80);

    expect(shownTrain(state).correction).toEqual({ kind: "wait", from: shown });
    expect(positions[0]).toBe(shown);
    expect(positions.every((position, index) => index === 0 || position >= positions[index - 1])).toBe(true);
    expect(positions.at(-1)).toBeGreaterThan(shown);
  });

  it.each([
    ["um recuo de 0,5 estações", 60, 102.5],
    ["um avanço de 0,8 estações", 100, 6],
  ])("%s desliza de forma contínua e termina aos 5 s", (_change, initialSeconds, seconds) => {
    const { shown, state } = corrected(initialSeconds, seconds);
    const [estimate] = trainsFrom(["MP", "RA", seconds], 10);

    expect(shownTrain(state).correction?.kind).toBe("glide");
    expect(shownPosition(state, 10)).toBeCloseTo(shown, 10);
    expect(largestStep(positionsBetween(state, 10, 15))).toBeLessThan(0.05);
    expect(shownPosition(state, 15)).toBe(liveTrainRoutePosition(estimate, at(15)));
  });

  it.each([
    ["um recuo de 0,19 estações espera", ["PI", "RA", 72.45], "wait"],
    ["um recuo de 0,21 estações desliza", ["PI", "RA", 74.55], "glide"],
    ["um avanço de 0,99 estações desliza", ["MP", "RA", 53.55], "glide"],
    ["um avanço de 1,01 estações salta", ["MP", "RA", 51.45], null],
  ] satisfies [string, Prediction, string | null][])("no limite, %s", (_change, prediction, kind) => {
    // Aos 10 s o comboio é mostrado a meio caminho entre Saldanha e Picoas.
    const state = respond(firstResponse(["PI", "RA", 62.5]), { second: 10, prediction });

    expect(shownTrain(state).correction?.kind ?? null).toBe(kind);
  });

  it("uma correção de 1,5 estações é imediata", () => {
    const state = respond(firstResponse(["PI", "RA", 100]), { second: 10, prediction: ["MP", "RA", 37.5] });

    expect(shownTrain(state).correction).toBeNull();
  });

  it("com menos movimento não desliza, mas continua a esperar nos pequenos recuos", () => {
    expect(shownTrain(corrected(100, 6, false).state).correction).toBeNull();
    expect(shownTrain(corrected(60, 60.5, false).state).correction?.kind).toBe("wait");
  });

  it("o traçado 3D e o diagrama usam a mesma posição durante a correção", () => {
    const train = shownTrain(corrected(100, 6).state);
    const track = lisbonTracks.Amarela;
    const projection = createMapProjection(network).points;
    const progress = liveTrainProgress(train, at(11));
    if (!progress) throw new Error("Comboio sem posição");
    const [fromCode, toCode] = [train.route[progress.fromIndex], train.route[progress.toIndex]];
    const distance = track.stopDistances[fromCode]
      + (track.stopDistances[toCode] - track.stopDistances[fromCode]) * progress.progress;

    expect(progress.stopped).toBe(false);
    expect(liveTrainTrackPosition(train, track, at(11))?.distance).toBeCloseTo(distance, 6);
    expect(liveTrainPosition(train, projection, at(11))?.x).toBeCloseTo(
      projection[fromCode].x + (projection[toCode].x - projection[fromCode].x) * progress.progress, 6,
    );
  });
});

describe("intervalos sem respostas", () => {
  const prediction: Prediction = ["MP", "OD", 60];

  it("o tempo sem respostas válidas não conta para os 30 s de falta", () => {
    const missing = respond(firstResponse(prediction), { second: 10 });

    // Os pedidos dos 20, 30 e 40 s falharam: contam só 15 dos 40 s.
    const afterFailures = respond(missing, { second: 50 });
    const stillShown = respond(afterFailures, { second: 60 });

    expect(shownTrain(afterFailures).missingSince).toBe(at(35));
    expect(stillShown.trains).toHaveLength(1);
    expect(respond(stillShown, { second: 65 }).trains).toEqual([]);
    expect(shownTrain(missing).missingSince).toBe(at(10));
  });

  it("o tempo sem respostas válidas não conta para os 60 s de inversão", () => {
    const oppositeTrip: Prediction = ["PI", "RA", 30];
    const opposite = respond(firstResponse(prediction), { second: 10, prediction: oppositeTrip });

    const afterFailures = respond(opposite, { second: 70, prediction: oppositeTrip });
    expect(shownTrain(afterFailures)).toMatchObject({ directionSign: -1, oppositeSince: at(55) });
    const almostConfirmed = respondEvery(afterFailures, 80, 110, () => oppositeTrip);
    expect(shownTrain(almostConfirmed).directionSign).toBe(-1);

    const confirmed = respond(almostConfirmed, { second: 115, prediction: oppositeTrip });

    expect(shownTrain(confirmed).directionSign).toBe(1);
  });

  it("depois de 2 min aceita logo o sentido novo e mantém a seleção", () => {
    const state = respond(firstResponse(prediction), { second: 120, prediction: ["PI", "RA", 30] });

    expect(shownTrain(state)).toMatchObject({ directionSign: 1, correction: null, oppositeSince: null });
    expect(state.selectedTrainId).toBe(TRAIN_ID);
  });

  it("os comboios saem do mapa aos 2 min", () => {
    const state = firstResponse(prediction);

    expect(expireLiveMap(state, at(120) - 1)).toBe(state);
    expect(expireLiveMap(state, at(120))).toMatchObject({ trains: [], selectedTrainId: null, lostTrainAt: null });
    expect(expireLiveMap(EMPTY_LIVE_MAP_STATE, at(120))).toBe(EMPTY_LIVE_MAP_STATE);
  });
});

it("um excerto real incoerente da linha Vermelha não inverte o comboio mostrado", () => {
  const excerpt: Prediction[] = [
    ["OL", "AP", 26], ["OS", "AP", 38], ["OL", "AP", 16], ["OL", "AP", 39], ["OS", "SS", 129], ["SA", "AP", 49],
    ["OL", "SS", 0], ["OS", "AP", 0], ["OL", "AP", 0], ["SS", "AP", 1], ["SA", "AP", 0], ["BV", "AP", 145],
    ["SS", "AP", 0], ["SS", "AP", 0], ["OS", "SS", 47], ["OS", "AP", 20],
  ];
  const responses = excerpt.map((prediction, index) => trainsFrom(prediction, index * 10, "Vermelha", "5D"));
  let state = EMPTY_LIVE_MAP_STATE;

  const shownDirections = responses.map((trains, index) => {
    state = updateLiveMap(state, trains, { now: at(index * 10), canGlide: true });
    return shownTrain(state).directionSign;
  });

  expect(countChanges(responses.map(([train]) => train.directionSign))).toBe(6);
  expect(countChanges(shownDirections)).toBe(0);
});

function countChanges(directions: number[]) {
  return directions.slice(1).filter((direction, index) => direction !== directions[index]).length;
}
