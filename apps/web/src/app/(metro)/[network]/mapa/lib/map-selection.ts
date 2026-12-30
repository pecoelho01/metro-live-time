import type { LiveTrain } from "@/app/(metro)/[network]/mapa/lib/live-map";
import type { Station } from "@/app/lib/metro/types";

/** O comboio pedido no endereço. */
export interface LinkedTrain {
  /** "" quando a ligação tem um formato inválido. */
  trainId: string;
  /** Estação da ligação, mostrada quando o comboio não está disponível. */
  station: Station | null;
}

export interface LineFrame {
  line: string;
}

export interface MapSelection {
  lineFilter: string;
  /** Um objeto novo por cada filtro escolhido pela pessoa: escolher a mesma linha volta a enquadrá-la. */
  lineToFrame: LineFrame | null;
  trains: LiveTrain[];
  selectedTrain: LiveTrain | null;
  selectedStation: Station | null;
  isTrainUnavailable: boolean;
  /** O comboio do endereço só é selecionado até a pessoa fazer a primeira escolha no mapa. */
  shouldFollowLink: boolean;
  hasResponse: boolean;
  /** Respostas seguidas sem o comboio selecionado. */
  missedResponses: number;
}

export type MapSelectionAction =
  | { type: "response"; trains: LiveTrain[]; link: LinkedTrain | null }
  | { type: "restart-link" }
  | { type: "select-line"; frame: LineFrame }
  | { type: "select-train"; train: LiveTrain }
  | { type: "select-station"; station: Station }
  | { type: "clear-selection" }
  | { type: "dismiss-notice" };

export const INITIAL_MAP_SELECTION: MapSelection = {
  lineFilter: "all",
  lineToFrame: null,
  trains: [],
  selectedTrain: null,
  selectedStation: null,
  isTrainUnavailable: false,
  shouldFollowLink: true,
  hasResponse: false,
  missedResponses: 0,
};

export function mapSelectionReducer(state: MapSelection, action: MapSelectionAction): MapSelection {
  switch (action.type) {
    case "response":
      return receiveTrains(state, action.trains, action.link);
    case "restart-link":
      return {
        ...state,
        lineToFrame: null,
        isTrainUnavailable: false,
        shouldFollowLink: true,
        hasResponse: false,
        missedResponses: 0,
      };
    case "select-line":
      return selectLine(chosenByPerson(state), action.frame);
    case "select-train":
      return { ...chosenByPerson(state), selectedTrain: action.train, selectedStation: null, missedResponses: 0 };
    case "select-station":
      return { ...chosenByPerson(state), selectedTrain: null, selectedStation: action.station, missedResponses: 0 };
    case "clear-selection":
      return { ...chosenByPerson(state), selectedTrain: null, selectedStation: null, missedResponses: 0 };
    case "dismiss-notice":
      return chosenByPerson(state);
    default: {
      const exhaustiveCheck: never = action;
      return exhaustiveCheck;
    }
  }
}

function chosenByPerson(state: MapSelection): MapSelection {
  return { ...state, shouldFollowLink: false, isTrainUnavailable: false };
}

/** Fecha os detalhes que não pertencem à linha escolhida. */
function selectLine(state: MapSelection, frame: LineFrame): MapSelection {
  const { line } = frame;
  const { selectedTrain, selectedStation } = state;
  const keepsTrain = line === "all" || selectedTrain?.line === line;
  const keepsStation = line === "all" || selectedStation?.lines.includes(line);

  return {
    ...state,
    lineFilter: line,
    lineToFrame: frame,
    selectedTrain: keepsTrain ? selectedTrain : null,
    selectedStation: keepsStation ? selectedStation : null,
    missedResponses: keepsTrain ? state.missedResponses : 0,
  };
}

function receiveTrains(state: MapSelection, trains: LiveTrain[], link: LinkedTrain | null): MapSelection {
  const next = { ...state, trains, hasResponse: true };
  const followedLink = state.shouldFollowLink ? link : null;
  const linkedTrain = trains.find((train) => train.id === followedLink?.trainId);

  if (linkedTrain) {
    return {
      ...next,
      lineFilter: linkedTrain.line,
      selectedTrain: linkedTrain,
      selectedStation: null,
      isTrainUnavailable: false,
      missedResponses: 0,
    };
  }
  if (followedLink && !state.hasResponse) {
    return showUnavailableTrain(next, followedLink.station);
  }
  return trackSelectedTrain(next, followedLink);
}

/**
 * À primeira falta o comboio fica no mapa, com a posição estimada; à segunda, os detalhes fecham com um aviso.
 */
function trackSelectedTrain(state: MapSelection, followedLink: LinkedTrain | null): MapSelection {
  const previousTrain = state.selectedTrain;
  if (!previousTrain) {
    return state;
  }

  const train = state.trains.find((candidate) => candidate.id === previousTrain.id);
  if (train) {
    return { ...state, selectedTrain: train, missedResponses: 0 };
  }
  if (state.missedResponses === 0) {
    return { ...state, trains: [...state.trains, previousTrain], missedResponses: 1 };
  }

  const wasLinked = followedLink?.trainId === previousTrain.id;
  return showUnavailableTrain(state, wasLinked ? followedLink.station : null);
}

function showUnavailableTrain(state: MapSelection, station: Station | null): MapSelection {
  return { ...state, selectedTrain: null, selectedStation: station, isTrainUnavailable: true, missedResponses: 0 };
}
