import { lisbonLineHeadwayMinutes, lisbonLineRoutes } from "@/app/lib/metro/lisbon/data";
import type { Timetable, TimetableRoute } from "@/app/lib/metro/types";

// Horário fictício e regular, para os testes de lógica não mudarem quando o Metro publica um horário novo.
// Substitui `lisbon/timetable-data` com `vi.mock`.
const FIRST_DEPARTURE_MINUTES = 6 * 60 + 30;
const LAST_DEPARTURE_MINUTES = 25 * 60 + 5;
const BETWEEN_STATIONS_SECONDS = 105;
const WEEKEND_HEADWAY_MINUTES = 15;

function offsets(stationCount: number): string {
  return Array.from({ length: stationCount - 1 }, (_, index) => index * BETWEEN_STATIONS_SECONDS).join(" ");
}

function startTimes(headwayMinutes: number): string {
  const followingTrains = Math.floor((LAST_DEPARTURE_MINUTES - FIRST_DEPARTURE_MINUTES) / headwayMinutes);
  return [FIRST_DEPARTURE_MINUTES * 60, ...Array.from({ length: followingTrains }, () => headwayMinutes * 60)].join(" ");
}

/** Comboios de terminal a terminal, ao intervalo de cada linha, com 105 s entre estações. */
const fullRoutes = Object.entries(lisbonLineRoutes).flatMap(([line, stations]) => (
  [stations, [...stations].reverse()].map((codes): TimetableRoute => ({
    line,
    stations: codes.join(" "),
    offsets: offsets(codes.length),
    weekday: startTimes(lisbonLineHeadwayMinutes[line as keyof typeof lisbonLineHeadwayMinutes]),
    weekend: startTimes(WEEKEND_HEADWAY_MINUTES),
  }))
));

const shortStations = lisbonLineRoutes.Amarela.slice(lisbonLineRoutes.Amarela.indexOf("CG")).reverse();
/** Três comboios que ficam no Campo Grande: passam no Marquês de Pombal às 10:00:45, 10:07:45 e 10:14:45. */
const shortRoute: TimetableRoute = {
  line: "Amarela",
  stations: shortStations.join(" "),
  offsets: offsets(shortStations.length),
  weekday: `${(9 * 60 + 59) * 60} 420 420`,
  weekend: "",
};

export const lisbonTimetable: Timetable = {
  version: "teste",
  periods: [{ validFrom: "20260101", validUntil: "20261231", exceptions: {}, routes: [...fullRoutes, shortRoute] }],
};
