import type { LiveTrain } from "@/app/(metro)/[network]/mapa/lib/live-map";
import {
  EMPTY_LIVE_MAP_STATE,
  expireLiveMap,
  updateLiveMap,
  type LiveMapState,
  type UpdateOptions,
} from "@/app/(metro)/[network]/mapa/lib/live-train-tracking";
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
  liveMap: LiveMapState;
  selectedStation: Station | null;
  /** O comboio do endereço não estava na primeira resposta. */
  isTrainUnavailable: boolean;
  /** O comboio do endereço só é selecionado até a pessoa fazer a primeira escolha no mapa. */
  shouldFollowLink: boolean;
  hasResponse: boolean;
}

export type MapSelectionAction =
  | { type: "response"; trains: LiveTrain[]; link: LinkedTrain | null; options: UpdateOptions }
  | { type: "closed"; now: number }
  | { type: "failure"; now: number }
  | { type: "restart-link" }
  | { type: "select-line"; frame: LineFrame }
  | { type: "select-train"; train: LiveTrain }
  | { type: "select-station"; station: Station }
  | { type: "clear-selection" }
  | { type: "dismiss-notice" };

export const INITIAL_MAP_SELECTION: MapSelection = {
  lineFilter: "all",
  lineToFrame: null,
  liveMap: EMPTY_LIVE_MAP_STATE,
  selectedStation: null,
  isTrainUnavailable: false,
  shouldFollowLink: true,
  hasResponse: false,
};

export function mapSelectionReducer(state: MapSelection, action: MapSelectionAction): MapSelection {
  switch (action.type) {
    case "response":
      return receiveTrains(state, action);
    case "closed":
      // Os comboios saem logo, sem o tempo de tolerância nem o aviso de comboio perdido.
      return { ...state, liveMap: { ...EMPTY_LIVE_MAP_STATE, updatedAt: new Date(action.now) } };
    case "failure":
      return { ...state, liveMap: expireLiveMap(state.liveMap, action.now) };
    case "restart-link":
      return { ...state, lineToFrame: null, isTrainUnavailable: false, shouldFollowLink: true, hasResponse: false };
    case "select-line":
      return selectLine(chosenByPerson(state), action.frame);
    case "select-train":
      return selectTrain(chosenByPerson(state), action.train.id);
    case "select-station":
      return { ...selectTrain(chosenByPerson(state), null), selectedStation: action.station };
    case "clear-selection":
      return selectTrain(chosenByPerson(state), null);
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

/** Uma nova escolha no mapa fecha a estação e retira o aviso do comboio que deixou de ter dados. */
function selectTrain(state: MapSelection, selectedTrainId: string | null): MapSelection {
  return { ...state, liveMap: { ...state.liveMap, selectedTrainId, lostTrainAt: null }, selectedStation: null };
}

export function selectedTrain({ trains, selectedTrainId }: LiveMapState): LiveTrain | null {
  return trains.find((train) => train.id === selectedTrainId) ?? null;
}

/** Fecha os detalhes que não pertencem à linha escolhida. */
function selectLine(state: MapSelection, frame: LineFrame): MapSelection {
  const { line } = frame;
  const train = selectedTrain(state.liveMap);
  const isOtherTrain = train !== null && line !== "all" && train.line !== line;
  const isOtherStation = line !== "all" && !state.selectedStation?.lines.includes(line);

  return {
    ...state,
    lineFilter: line,
    lineToFrame: frame,
    liveMap: isOtherTrain ? { ...state.liveMap, selectedTrainId: null } : state.liveMap,
    selectedStation: isOtherStation ? null : state.selectedStation,
  };
}

function receiveTrains(
  state: MapSelection,
  { trains, link, options }: Extract<MapSelectionAction, { type: "response" }>,
): MapSelection {
  const next = { ...state, liveMap: updateLiveMap(state.liveMap, trains, options), hasResponse: true };
  if (!link || !state.shouldFollowLink) {
    return next;
  }

  const linkedTrain = next.liveMap.trains.find((train) => train.id === link.trainId);
  if (linkedTrain) {
    // A partir daqui é uma seleção normal: fechado ou perdido, o comboio não volta a abrir sozinho.
    return { ...selectTrain(chosenByPerson(next), linkedTrain.id), lineFilter: linkedTrain.line };
  }
  if (state.hasResponse) {
    return next;
  }
  return { ...selectTrain(next, null), selectedStation: link.station, isTrainUnavailable: true };
}
