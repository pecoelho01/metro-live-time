export type NetworkId = "lisbon" | "porto";
export type NetworkSlug = "lisboa" | "porto";

export interface Station {
  code: string;
  name: string;
  lines: string[];
}

export type DayType = "weekday" | "weekend";

export interface TimetableRoute {
  line: string;
  /** Códigos de estação por ordem de passagem, separados por espaços. A última é o destino. */
  stations: string;
  /** Segundos desde a primeira partida até à partida de cada estação; o destino não tem partida. */
  offsets: string;
  /** Partidas da primeira estação, em segundos do dia de serviço: a primeira e depois as diferenças. */
  weekday: string;
  weekend: string;
}

/** Horário em vigor entre duas datas, no formato AAAAMMDD. */
export interface TimetablePeriod {
  validFrom: string;
  validUntil: string;
  /** Datas em que o horário não segue o dia da semana nem os feriados calculados. */
  exceptions: Record<string, DayType>;
  routes: TimetableRoute[];
}

/** Horário oficial, gerado a partir do GTFS. */
export interface Timetable {
  version: string;
  /** Períodos seguidos, por ordem: o atual e, se já estiver publicado, o que o substitui. */
  periods: TimetablePeriod[];
}

export interface NetworkConfig {
  id: NetworkId;
  slug: NetworkSlug;
  label: string;
  shortLabel: string;
  dataMode: "live" | "estimated";
  sunlightCoordinates: [number, number];
  destinationSearchBounds: {
    low: { latitude: number; longitude: number };
    high: { latitude: number; longitude: number };
  };
  stations: Station[];
  lineClass: Record<string, string>;
  coordinates: Record<string, [number, number]>;
  lineRoutes: Record<string, string[]>;
  lineTerminals: Record<string, string[]>;
  lineHeadwayMinutes: Record<string, number>;
  statusLines: string[];
  /** Horário usado nas estimativas; `null` quando só há o intervalo de cada linha. */
  timetable: Timetable | null;
}
