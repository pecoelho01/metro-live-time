import type { DayType, Timetable, TimetablePeriod, TimetableRoute } from "@/app/lib/metro/types";

// O dia de serviço muda às 03:00: até lá, continua o horário do dia anterior.
const SERVICE_DAY_START_HOUR = 3;
const DAY_SECONDS = 24 * 60 * 60;
const HOUR_SECONDS = 60 * 60;
const DAY_MS = DAY_SECONDS * 1_000;
/** Feriados nacionais obrigatórios com data fixa e o Santo António (13 de junho), como MMDD. */
const FIXED_HOLIDAYS = new Set(["0101", "0425", "0501", "0610", "0613", "0815", "1005", "1101", "1201", "1208", "1225"]);
/** Sexta-feira Santa, Páscoa e Corpo de Deus, em dias a contar do domingo de Páscoa. */
const EASTER_HOLIDAY_OFFSETS = [-2, 0, 60];
const LISBON_CLOCK_FORMATTER = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Lisbon",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

export interface TimetableDeparture {
  /** Segundos desde as 00:00 do dia de serviço; pode passar das 24 horas. */
  time: number;
  /** Última estação do comboio, que pode não ser o terminal da linha. */
  destinationCode: string;
  nextStationCode: string;
}

/** Partidas ordenadas por linha e estação. */
type LineDepartures = Map<string, Map<string, TimetableDeparture[]>>;

// Preparar a tabela percorre todas as viagens; o mapa consulta-a para 50 estações de cada vez.
const preparedPeriods = new WeakMap<TimetablePeriod, Record<DayType, LineDepartures>>();

/** Dia de serviço (AAAAMMDD) e segundos desde as suas 00:00, pela hora de Lisboa. */
export function lisbonServiceClock(now: Date): { date: string; seconds: number } {
  const parts = Object.fromEntries(
    LISBON_CLOCK_FORMATTER.formatToParts(now).map((part) => [part.type, Number(part.value)]),
  );
  const { year, month, day, hour, minute, second } = parts;
  if (![year, month, day, hour, minute, second].every(Number.isFinite)) {
    throw new Error("Não foi possível calcular a hora local de Lisboa.");
  }

  const isPreviousDay = hour < SERVICE_DAY_START_HOUR;
  const serviceDate = new Date(Date.UTC(year, month - 1, isPreviousDay ? day - 1 : day));
  const seconds = hour * HOUR_SECONDS + minute * 60 + second;
  return { date: formatDate(serviceDate), seconds: isPreviousDay ? seconds + DAY_SECONDS : seconds };
}

function formatDate(date: Date): string {
  return date.toISOString().slice(0, 10).replaceAll("-", "");
}

/** Domingo de Páscoa no calendário gregoriano (algoritmo de Meeus/Jones/Butcher). */
function easterSunday(year: number): number {
  const goldenNumber = year % 19;
  const century = Math.floor(year / 100);
  const yearOfCentury = year % 100;
  const correction = Math.floor((century - Math.floor((century + 8) / 25) + 1) / 3);
  const epact = (19 * goldenNumber + century - Math.floor(century / 4) - correction + 15) % 30;
  const weekdayShift = (32 + 2 * (century % 4) + 2 * Math.floor(yearOfCentury / 4) - epact - (yearOfCentury % 4)) % 7;
  const monthShift = Math.floor((goldenNumber + 11 * epact + 22 * weekdayShift) / 451);
  const dayNumber = epact + weekdayShift - 7 * monthShift + 114;
  return Date.UTC(year, Math.floor(dayNumber / 31) - 1, (dayNumber % 31) + 1);
}

function isHoliday(date: string): boolean {
  if (FIXED_HOLIDAYS.has(date.slice(4))) return true;

  const easter = easterSunday(Number(date.slice(0, 4)));
  return EASTER_HOLIDAY_OFFSETS.some((offset) => formatDate(new Date(easter + offset * DAY_MS)) === date);
}

/** O período mais recente que já começou. Fora da validade da tabela, é usado o mais próximo. */
function periodAt(timetable: Timetable, date: string): TimetablePeriod {
  return timetable.periods.filter((period) => period.validFrom <= date).at(-1) ?? timetable.periods[0];
}

/** Os fins de semana e os feriados têm o mesmo horário; as exceções da tabela prevalecem. */
export function serviceDayType(timetable: Timetable, date: string): DayType {
  const exception = periodAt(timetable, date).exceptions[date];
  if (exception) return exception;

  const weekDay = new Date(`${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6)}T00:00:00Z`).getUTCDay();
  return weekDay === 0 || weekDay === 6 || isHoliday(date) ? "weekend" : "weekday";
}

function decodeNumbers(text: string): number[] {
  return text ? text.split(" ").map(Number) : [];
}

function addRoute(lines: LineDepartures, route: TimetableRoute, dayType: DayType) {
  const stationCodes = route.stations.split(" ");
  const offsets = decodeNumbers(route.offsets);
  const destinationCode = stationCodes[stationCodes.length - 1];
  const stations = lines.get(route.line) ?? new Map<string, TimetableDeparture[]>();
  lines.set(route.line, stations);

  let start = 0;
  for (const difference of decodeNumbers(route[dayType])) {
    start += difference;
    offsets.forEach((offset, index) => {
      const departures = stations.get(stationCodes[index]) ?? [];
      departures.push({ time: start + offset, destinationCode, nextStationCode: stationCodes[index + 1] });
      stations.set(stationCodes[index], departures);
    });
  }
}

/** Partidas de um tipo de dia. O script que gera a tabela também a usa, para a confirmar com o GTFS. */
export function periodDepartures(period: TimetablePeriod, dayType: DayType): LineDepartures {
  const lines: LineDepartures = new Map();
  for (const route of period.routes) addRoute(lines, route, dayType);
  for (const stations of lines.values()) {
    for (const departures of stations.values()) departures.sort((left, right) => left.time - right.time);
  }
  return lines;
}

function lineDepartures(timetable: Timetable, line: string, date: string) {
  const period = periodAt(timetable, date);
  let prepared = preparedPeriods.get(period);
  if (!prepared) {
    prepared = { weekday: periodDepartures(period, "weekday"), weekend: periodDepartures(period, "weekend") };
    preparedPeriods.set(period, prepared);
  }
  return prepared[serviceDayType(timetable, date)].get(line);
}

/**
 * Partidas que ainda faltam hoje numa estação, nos dois sentidos da linha. A tabela é usada mesmo fora do seu
 * período de validade: um horário antigo é melhor do que nenhum.
 */
export function upcomingDepartures(timetable: Timetable, line: string, stationCode: string, now: Date) {
  const clock = lisbonServiceClock(now);
  const departures = lineDepartures(timetable, line, clock.date)?.get(stationCode) ?? [];
  return {
    nowSeconds: clock.seconds,
    departures: departures.filter((departure) => departure.time >= clock.seconds),
  };
}

/**
 * Intervalo médio entre comboios de uma linha na hora atual: a média de todos os intervalos que terminam nesta
 * hora, em todas as estações e sentidos. Assim, um reforço num só troço pesa só nas estações que serve.
 * Devolve `null` quando não há comboios nesta hora ou quando o último já passou em todas as estações.
 */
export function averageHeadwaySeconds(timetable: Timetable, line: string, now: Date): number | null {
  const clock = lisbonServiceClock(now);
  const hourStart = clock.seconds - (clock.seconds % HOUR_SECONDS);
  const gaps: number[] = [];
  let hasRemainingTrains = false;

  for (const departures of lineDepartures(timetable, line, clock.date)?.values() ?? []) {
    const previousByDirection = new Map<string, number>();
    for (const { time, nextStationCode } of departures) {
      hasRemainingTrains ||= time >= clock.seconds;
      const previous = previousByDirection.get(nextStationCode);
      if (previous !== undefined && time >= hourStart && time < hourStart + HOUR_SECONDS) gaps.push(time - previous);
      previousByDirection.set(nextStationCode, time);
    }
  }

  return hasRemainingTrains && gaps.length ? gaps.reduce((total, gap) => total + gap, 0) / gaps.length : null;
}
