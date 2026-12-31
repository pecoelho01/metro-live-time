import { liveTrainRoutePosition, type LiveTrain, type PositionCorrection } from "@/app/(metro)/[network]/mapa/lib/live-map";

const MAXIMUM_ABSENCE_MS = 30_000;
const REVERSAL_CONFIRMATION_MS = 60_000;
const MAXIMUM_WAIT_STATIONS = 0.2; // cerca de 160 m
const MAXIMUM_GLIDE_STATIONS = 1; // cerca de 800 m
const MAXIMUM_DATA_AGE_MS = 120_000;
// O intervalo normal entre respostas é de 10 s mais a demora do pedido; o resto foi tempo sem dados.
const MAXIMUM_COUNTED_INTERVAL_MS = 15_000;

export interface LiveMapState {
  trains: LiveTrain[];
  updatedAt: Date | null;
  selectedTrainId: string | null;
  /** Instante em que o comboio selecionado saiu do mapa por falta de dados. */
  lostTrainAt: number | null;
}

export interface UpdateOptions {
  now: number;
  /** Falso quando a pessoa pediu menos movimento. */
  canGlide: boolean;
}

export const EMPTY_LIVE_MAP_STATE: LiveMapState = {
  trains: [],
  updatedAt: null,
  selectedTrainId: null,
  lostTrainAt: null,
};

/** Junta uma resposta válida ao que o mapa mostrava. */
export function updateLiveMap(state: LiveMapState, nextTrains: LiveTrain[], options: UpdateOptions): LiveMapState {
  // Depois de um intervalo longo, o que se mostrava já não serve para comparar.
  const previousTrains = hasExpiredData(state, options.now) ? [] : withoutUncountedTime(state, options.now);
  const trains = trackTrains(previousTrains, nextTrains, options);
  const isSelectionLost = state.selectedTrainId !== null
    && !trains.some((train) => train.id === state.selectedTrainId);

  return {
    trains,
    updatedAt: new Date(options.now),
    selectedTrainId: isSelectionLost ? null : state.selectedTrainId,
    lostTrainAt: isSelectionLost ? options.now : state.lostTrainAt,
  };
}

/** Retira os comboios quando os dados são demasiado antigos para estimar posições. */
export function expireLiveMap(state: LiveMapState, now: number): LiveMapState {
  return hasExpiredData(state, now) ? { ...state, trains: [], selectedTrainId: null } : state;
}

function hasExpiredData({ updatedAt }: LiveMapState, now: number): boolean {
  return updatedAt !== null && now - updatedAt.getTime() >= MAXIMUM_DATA_AGE_MS;
}

/** Adianta as contagens em curso, para o tempo sem respostas válidas não contar para os prazos. */
function withoutUncountedTime({ trains, updatedAt }: LiveMapState, now: number): LiveTrain[] {
  const uncountedTime = updatedAt === null ? 0 : now - updatedAt.getTime() - MAXIMUM_COUNTED_INTERVAL_MS;
  if (uncountedTime <= 0) {
    return trains;
  }

  function postpone(instant: number | null) {
    return instant === null ? null : instant + uncountedTime;
  }

  return trains.map((train) => ({
    ...train,
    missingSince: postpone(train.missingSince),
    oppositeSince: postpone(train.oppositeSince),
  }));
}

/** Os comboios em falta ficam no fim da lista. */
function trackTrains(previousTrains: LiveTrain[], nextTrains: LiveTrain[], options: UpdateOptions): LiveTrain[] {
  const previousById = new Map(previousTrains.map((train) => [train.id, train]));
  const nextIds = new Set(nextTrains.map((train) => train.id));
  const presentTrains = nextTrains.map((nextTrain) => {
    const previousTrain = previousById.get(nextTrain.id);
    return previousTrain ? updatePresentTrain(previousTrain, nextTrain, options) : nextTrain;
  });
  const missingTrains = previousTrains
    .filter((train) => !nextIds.has(train.id))
    .flatMap((train) => keepMissingTrain(train, options.now));

  return [...presentTrains, ...missingTrains];
}

function updatePresentTrain(previous: LiveTrain, next: LiveTrain, options: UpdateOptions): LiveTrain {
  if (next.directionSign !== previous.directionSign) {
    const stationsLeft = stationsToTerminal(previous, options.now);
    if (stationsLeft !== null && stationsLeft > 0 && !isReversalConfirmed(previous, stationsLeft, options.now)) {
      return holdTrip(previous, stationsLeft, options.now);
    }
  }

  return { ...next, correction: positionCorrection(previous, next, options) };
}

/** No último troço nunca se confirma: o comboio chega primeiro ao terminal. */
function isReversalConfirmed(train: LiveTrain, stationsLeft: number, now: number): boolean {
  return !isLastStretch(stationsLeft)
    && train.oppositeSince !== null
    && now - train.oppositeSince >= REVERSAL_CONFIRMATION_MS;
}

/** Mantém a viagem mostrada, porque a resposta no sentido contrário pode ser um erro dos dados. */
function holdTrip(train: LiveTrain, stationsLeft: number, now: number): LiveTrain {
  const oppositeSince = isLastStretch(stationsLeft) ? train.oppositeSince : train.oppositeSince ?? now;
  // As previsões guardadas são de uma resposta anterior: os tempos do cartão passam a estimativas.
  return { ...train, predictions: [], missingSince: null, oppositeSince };
}

/** Devolve o comboio enquanto a falta for curta, e uma lista vazia quando tem de sair do mapa. */
function keepMissingTrain(train: LiveTrain, now: number): LiveTrain[] {
  const stationsLeft = stationsToTerminal(train, now);
  // No último troço a contagem recomeça, para o comboio chegar ao terminal antes de sair.
  const isFinishingTrip = stationsLeft !== null && stationsLeft > 0 && isLastStretch(stationsLeft);
  const missingSince = isFinishingTrip ? now : train.missingSince ?? now;

  return now - missingSince < MAXIMUM_ABSENCE_MS ? [{ ...train, missingSince }] : [];
}

/** Estações que faltam à posição mostrada para chegar ao terminal do sentido mostrado. */
function stationsToTerminal(train: LiveTrain, now: number): number | null {
  const position = liveTrainRoutePosition(train, now);
  if (position === null) {
    return null;
  }

  const terminalIndex = train.directionSign === 1 ? train.route.length - 1 : 0;
  return (terminalIndex - position) * train.directionSign;
}

function isLastStretch(stationsLeft: number): boolean {
  return stationsLeft <= 1;
}

/** Como passar da posição mostrada à nova estimativa; `null` salta logo para ela. */
function positionCorrection(previous: LiveTrain, next: LiveTrain, options: UpdateOptions): PositionCorrection | null {
  const shownPosition = liveTrainRoutePosition(previous, options.now);
  const estimatedPosition = liveTrainRoutePosition(next, options.now);
  if (shownPosition === null || estimatedPosition === null) {
    return null;
  }

  const gap = estimatedPosition - shownPosition;
  if (gap === 0 || Math.abs(gap) > MAXIMUM_GLIDE_STATIONS) {
    return null;
  }

  // Um pequeno recuo espera parado, mesmo com menos movimento: o comboio nunca anda para trás.
  const advance = gap * next.directionSign;
  if (advance < 0 && advance >= -MAXIMUM_WAIT_STATIONS) {
    return { kind: "wait", from: shownPosition };
  }

  return options.canGlide ? { kind: "glide", gap, startedAt: options.now } : null;
}
