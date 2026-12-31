// Gera o horário de Lisboa usado nas estimativas, a partir da pasta de um GTFS do Metro já extraído.
//
//   node scripts/generate-lisbon-timetable.mjs <pasta-do-gtfs> [ficheiro-de-saída] [data-de-referência AAAAMMDD]
//   node scripts/generate-lisbon-timetable.mjs --check-validity [ficheiro-da-tabela] [data-de-referência AAAAMMDD]
//
// O GTFS é um dado externo: tudo o que entra na tabela é validado e, se algo falhar, o ficheiro não é escrito.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { lisbonLineRoutes, lisbonLineTerminals } from "../apps/web/src/app/lib/metro/lisbon/data.ts";
import { periodDepartures } from "../apps/web/src/app/lib/metro/timetable.ts";

const DEFAULT_OUTPUT = fileURLToPath(new URL("../apps/web/src/app/lib/metro/lisbon/timetable-data.ts", import.meta.url));
const LINES_BY_ROUTE_ID = { A: "Azul", B: "Amarela", C: "Verde", D: "Vermelha" };
const WEEKDAY_COLUMNS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const DAY_TYPE_BY_PATTERN = { 1111100: "weekday", "0000011": "weekend" };
const DAY_TYPES = ["weekday", "weekend"];
// O dia de serviço começa às 03:00; a aplicação não saberia mostrar partidas fora deste intervalo.
const FIRST_SERVICE_SECOND = 3 * 3600;
const LAST_SERVICE_SECOND = 27 * 3600 - 1;
const MINIMUM_REMAINING_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Lê um CSV com cabeçalho, com aspas, BOM e fins de linha do Windows. */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let isQuoted = false;
  const content = text.replace(/^\uFEFF/, "");

  for (let index = 0; index < content.length; index += 1) {
    const character = content[index];
    if (isQuoted) {
      if (character !== "\"") field += character;
      else if (content[index + 1] === "\"") field += content[++index];
      else isQuoted = false;
    } else if (character === "\"") {
      isQuoted = true;
    } else if (character === ",") {
      row.push(field);
      field = "";
    } else if (character === "\n") {
      rows.push([...row, field]);
      row = [];
      field = "";
    } else if (character !== "\r") {
      field += character;
    }
  }
  if (field || row.length) rows.push([...row, field]);

  const [header = [], ...records] = rows.filter((cells) => cells.some((cell) => cell !== ""));
  return records.map((cells) => Object.fromEntries(header.map((column, index) => [column.trim(), cells[index] ?? ""])));
}

function readTable(directory, name, columns) {
  const path = join(directory, `${name}.txt`);
  if (!existsSync(path)) throw new Error(`Falta o ficheiro ${name}.txt.`);

  const records = parseCsv(readFileSync(path, "utf8"));
  if (records.length === 0) throw new Error(`O ficheiro ${name}.txt está vazio.`);

  const missingColumns = columns.filter((column) => !(column in records[0]));
  if (missingColumns.length) throw new Error(`Faltam colunas em ${name}.txt: ${missingColumns.join(", ")}.`);
  return records;
}

function requireDate(text, context) {
  const isValid = /^\d{8}$/.test(text) && formatDate(new Date(dateToTime(text))) === text;
  if (!isValid) throw new Error(`Data inválida em ${context}: ${JSON.stringify(text)}.`);
  return text;
}

function dateToTime(date) {
  return Date.UTC(Number(date.slice(0, 4)), Number(date.slice(4, 6)) - 1, Number(date.slice(6, 8)));
}

function formatDate(date) {
  return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10).replaceAll("-", "");
}

/** Ordem cronológica de datas AAAAMMDD. */
function compareDates(left, right) {
  return Number(left) - Number(right);
}

function addDays(date, days) {
  return formatDate(new Date(dateToTime(date) + days * DAY_MS));
}

export function todayInLisbon(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Lisbon" }).format(now).replaceAll("-", "");
}

/** Serviços do calendário que ainda não acabaram na data de referência, com o seu tipo de dia. */
function readServices(calendar, referenceDate) {
  const services = calendar.map((record) => ({
    id: record.service_id,
    start: requireDate(record.start_date, "calendar.txt"),
    end: requireDate(record.end_date, "calendar.txt"),
    pattern: WEEKDAY_COLUMNS.map((column) => record[column]).join(""),
  }));

  return services.filter(({ end }) => end >= referenceDate).map(({ pattern, ...service }) => {
    const dayType = DAY_TYPE_BY_PATTERN[pattern];
    if (!dayType) throw new Error(`O serviço ${service.id} não é de dias úteis nem de fim de semana (${pattern}).`);
    return { ...service, dayType };
  });
}

/**
 * Períodos seguidos a partir da data de referência, escolhidos pelas datas do calendário e não pelos nomes dos
 * serviços. O horário seguinte entra na tabela logo que é publicado, para a aplicação mudar no próprio dia.
 */
function selectPeriods(calendar, referenceDate) {
  const services = readServices(calendar, referenceDate);
  const changeDates = [...new Set(services.flatMap(({ start, end }) => [start, addDays(end, 1)]))].sort(compareDates);
  const periods = changeDates.slice(0, -1).map((validFrom, index) => {
    const validUntil = addDays(changeDates[index + 1], -1);
    const active = services.filter(({ start, end }) => start <= validFrom && end >= validUntil);
    return { validFrom, validUntil, services: new Map(active.map(({ id, dayType }) => [id, dayType])) };
  }).filter(({ validUntil }) => validUntil >= referenceDate);

  if (!periods.length || periods[0].validFrom > referenceDate) throw new Error(`Não há serviço em ${referenceDate}.`);
  for (const period of periods) {
    for (const dayType of DAY_TYPES) {
      if (![...period.services.values()].includes(dayType)) {
        const name = dayType === "weekday" ? "dias úteis" : "fim de semana";
        throw new Error(`Não há serviço de ${name} entre ${period.validFrom} e ${period.validUntil}.`);
      }
    }
  }
  return periods;
}

function regularServices(services, date) {
  const weekDay = new Date(dateToTime(date)).getUTCDay();
  const dayType = weekDay === 0 || weekDay === 6 ? "weekend" : "weekday";
  return new Set([...services].filter(([, serviceDayType]) => serviceDayType === dayType).map(([id]) => id));
}

/** O tipo de dia do conjunto de serviços de uma exceção, que tem de ser um dos dois horários completos. */
function exceptionDayType(services, activeIds, date) {
  const match = DAY_TYPES.find((dayType) => {
    const expected = [...services].filter(([, serviceDayType]) => serviceDayType === dayType);
    return expected.length === activeIds.size && expected.every(([id]) => activeIds.has(id));
  });
  if (!match) throw new Error(`A exceção de ${date} não corresponde ao horário de dias úteis nem ao de fim de semana.`);
  return match;
}

function buildExceptions(calendarDates, { services, validFrom, validUntil }) {
  const servicesByDate = new Map();

  for (const record of calendarDates) {
    const date = requireDate(record.date, "calendar_dates.txt");
    if (date < validFrom || date > validUntil) continue;
    if (!["1", "2"].includes(record.exception_type)) {
      throw new Error(`Tipo de exceção inválido em ${date}: ${JSON.stringify(record.exception_type)}.`);
    }

    const activeIds = servicesByDate.get(date) ?? regularServices(services, date);
    if (record.exception_type === "2") activeIds.delete(record.service_id);
    else if (services.has(record.service_id)) activeIds.add(record.service_id);
    else throw new Error(`A exceção de ${date} usa um serviço fora do calendário em vigor: ${record.service_id}.`);
    servicesByDate.set(date, activeIds);
  }

  return Object.fromEntries([...servicesByDate].sort(([left], [right]) => compareDates(left, right)).map(([date, activeIds]) => (
    [date, exceptionDayType(services, activeIds, date)]
  )));
}

/** Estação de cada paragem: a estação-mãe, ou a própria paragem quando já é a estação. */
function stationsByStop(stops) {
  return new Map(stops.map((stop) => [stop.stop_id, stop.parent_station || stop.stop_id]));
}

function parseTime(text, tripId) {
  const match = /^(\d{1,2}):([0-5]\d):([0-5]\d)$/.exec(text);
  if (!match) throw new Error(`Hora inválida na viagem ${tripId}: ${JSON.stringify(text)}.`);
  return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
}

function stopTimesByTrip(stopTimes) {
  const byTrip = new Map();
  for (const record of stopTimes) {
    if (!/^\d+$/.test(record.stop_sequence)) {
      throw new Error(`Ordem de paragem inválida na viagem ${record.trip_id}.`);
    }
    const records = byTrip.get(record.trip_id) ?? [];
    records.push(record);
    byTrip.set(record.trip_id, records);
  }
  return byTrip;
}

/** Os índices na linha têm de subir sempre ou descer sempre. Devolve o terminal desse sentido. */
function directionTerminal(line, stationCodes, tripId) {
  const route = lisbonLineRoutes[line];
  const indices = stationCodes.map((code) => route.indexOf(code));
  if (indices.includes(-1)) {
    const unknown = stationCodes.filter((code) => !route.includes(code));
    throw new Error(`Estação desconhecida na linha ${line}: ${unknown.join(", ")} (viagem ${tripId}).`);
  }

  const step = Math.sign(indices[1] - indices[0]);
  if (step === 0 || indices.some((index, position) => position > 0 && Math.sign(index - indices[position - 1]) !== step)) {
    throw new Error(`A viagem ${tripId} não segue um sentido da linha ${line}.`);
  }
  return step > 0 ? route.at(-1) : route[0];
}

function describeTrip({ trip, records, stations }) {
  const line = LINES_BY_ROUTE_ID[trip.route_id];
  if (!line) throw new Error(`Linha desconhecida: ${JSON.stringify(trip.route_id)} (viagem ${trip.trip_id}).`);
  if (records.length < 2) throw new Error(`A viagem ${trip.trip_id} não tem pelo menos duas paragens.`);

  const ordered = [...records].sort((left, right) => Number(left.stop_sequence) - Number(right.stop_sequence));
  const stationCodes = ordered.map((record) => {
    const code = stations.get(record.stop_id);
    if (!code) throw new Error(`Paragem desconhecida: ${record.stop_id} (viagem ${trip.trip_id}).`);
    return code;
  });
  const terminal = directionTerminal(line, stationCodes, trip.trip_id);

  // A última paragem não é uma partida: ninguém embarca num comboio que lá termina.
  const departures = ordered.slice(0, -1).map((record) => parseTime(record.departure_time, trip.trip_id));
  const isOrdered = departures.every((time, position) => position === 0 || time >= departures[position - 1]);
  if (!isOrdered) throw new Error(`As horas da viagem ${trip.trip_id} andam para trás.`);
  if (departures[0] < FIRST_SERVICE_SECOND || departures.at(-1) > LAST_SERVICE_SECOND) {
    throw new Error(`A viagem ${trip.trip_id} tem partidas fora do dia de serviço (03:00 às 27:00).`);
  }

  return {
    line,
    terminal,
    stations: stationCodes.join(" "),
    start: departures[0],
    offsets: departures.map((time) => time - departures[0]).join(" "),
  };
}

/** Junta as viagens com o mesmo percurso (estações e tempos entre elas). */
function groupByRoute(trips) {
  const routes = new Map();
  for (const trip of trips) {
    const key = `${trip.line}|${trip.stations}|${trip.offsets}`;
    const route = routes.get(key) ?? {
      line: trip.line,
      stations: trip.stations,
      offsets: trip.offsets,
      weekday: new Set(),
      weekend: new Set(),
    };
    route[trip.dayType].add(trip.start);
    routes.set(key, route);
  }

  return [...routes].sort(([left], [right]) => (left < right ? -1 : 1)).map(([, route]) => ({
    ...route,
    weekday: encodeStartTimes(route.weekday),
    weekend: encodeStartTimes(route.weekend),
  }));
}

/** A primeira hora em segundos e as seguintes como diferença para a anterior. */
function encodeStartTimes(startTimes) {
  const sorted = [...startTimes].sort((left, right) => left - right);
  return sorted.map((time, position) => time - (sorted[position - 1] ?? 0)).join(" ");
}

function requireEveryDirection(trips) {
  const found = new Set(trips.map((trip) => `${trip.line}|${trip.terminal}|${trip.dayType}`));
  for (const [line, terminals] of Object.entries(lisbonLineTerminals)) {
    for (const terminal of terminals) {
      for (const dayType of DAY_TYPES) {
        if (!found.has(`${line}|${terminal}|${dayType}`)) {
          throw new Error(`Não há comboios da linha ${line} no sentido ${terminal} (${dayType}).`);
        }
      }
    }
  }
}

function readTrips(directory) {
  const trips = readTable(directory, "trips", ["route_id", "service_id", "trip_id"]);
  const stations = stationsByStop(readTable(directory, "stops", ["stop_id", "parent_station"]));
  const columns = ["trip_id", "departure_time", "stop_id", "stop_sequence"];
  const stopTimes = stopTimesByTrip(readTable(directory, "stop_times", columns));

  return trips.map((trip) => ({ trip, records: stopTimes.get(trip.trip_id) ?? [], stations }));
}

/** Confirma, uma a uma, que a aplicação lê da tabela as mesmas partidas que estão no GTFS. */
export function verifyPeriod(period, trips, services) {
  for (const dayType of DAY_TYPES) {
    const expected = new Set();
    for (const { trip, records, stations } of trips) {
      if (services.get(trip.service_id) !== dayType) continue;

      const line = LINES_BY_ROUTE_ID[trip.route_id];
      const last = records.reduce((left, right) => (
        Number(right.stop_sequence) > Number(left.stop_sequence) ? right : left
      ));
      for (const record of records) {
        if (record === last) continue;
        const time = parseTime(record.departure_time, trip.trip_id);
        expected.add([line, stations.get(record.stop_id), time, stations.get(last.stop_id)].join("|"));
      }
    }

    const found = new Set([...periodDepartures(period, dayType)].flatMap(([line, byStation]) => (
      [...byStation].flatMap(([code, departures]) => (
        departures.map(({ time, destinationCode }) => [line, code, time, destinationCode].join("|"))
      ))
    )));
    const different = [...expected].filter((key) => !found.has(key)).concat([...found].filter((key) => !expected.has(key)));
    if (different.length) {
      throw new Error(`A tabela não coincide com o GTFS em ${different.length} partidas (por exemplo, ${different[0]}).`);
    }
  }
}

function buildPeriod({ validFrom, validUntil, services }, trips, calendarDates) {
  const periodTrips = trips.filter(({ trip }) => services.has(trip.service_id));
  const describedTrips = periodTrips.map((entry) => ({
    ...describeTrip(entry),
    dayType: services.get(entry.trip.service_id),
  }));
  requireEveryDirection(describedTrips);

  const period = {
    validFrom,
    validUntil,
    exceptions: buildExceptions(calendarDates, { services, validFrom, validUntil }),
    routes: groupByRoute(describedTrips),
  };
  verifyPeriod(period, periodTrips, services);
  return period;
}

function readFeedVersion(directory) {
  const [feed] = readTable(directory, "feed_info", ["feed_version"]);
  if (!/^[\w. -]{1,40}$/.test(feed.feed_version)) {
    throw new Error(`Versão do GTFS inválida: ${JSON.stringify(feed.feed_version)}.`);
  }
  return feed.feed_version;
}

export function buildTimetable(directory, referenceDate) {
  if (existsSync(join(directory, "frequencies.txt"))) {
    throw new Error("O GTFS passou a usar frequencies.txt, que este script não lê.");
  }
  const calendarColumns = ["service_id", ...WEEKDAY_COLUMNS, "start_date", "end_date"];
  const periods = selectPeriods(readTable(directory, "calendar", calendarColumns), referenceDate);
  // Algumas versões do GTFS não trazem este ficheiro.
  const calendarDates = existsSync(join(directory, "calendar_dates.txt"))
    ? readTable(directory, "calendar_dates", ["service_id", "date", "exception_type"])
    : [];
  const trips = readTrips(directory);

  return {
    version: readFeedVersion(directory),
    periods: periods.map((period) => buildPeriod(period, trips, calendarDates)),
  };
}

function renderPeriod({ routes, ...metadata }) {
  return [
    "    {",
    ...Object.entries(metadata).map(([name, content]) => `      ${name}: ${JSON.stringify(content)},`),
    "      routes: [",
    ...routes.map((route) => `        ${JSON.stringify(route)},`),
    "      ],",
    "    },",
  ];
}

export function renderTimetable({ version, periods }) {
  return [
    "// Ficheiro gerado por scripts/generate-lisbon-timetable.mjs a partir do GTFS do Metro de Lisboa. Não editar.",
    "import type { Timetable } from \"@/app/lib/metro/types\";",
    "",
    "export const lisbonTimetable: Timetable = {",
    `  version: ${JSON.stringify(version)},`,
    "  periods: [",
    ...periods.flatMap(renderPeriod),
    "  ],",
    "};",
    "",
  ].join("\n");
}

export function remainingDays(validUntil, referenceDate) {
  return Math.round((dateToTime(validUntil) - dateToTime(referenceDate)) / DAY_MS);
}

async function checkValidity(tablePath, referenceDate) {
  const { lisbonTimetable } = await import(pathToFileURL(resolve(tablePath)).href);
  const validUntil = requireDate(lisbonTimetable.periods.at(-1).validUntil, tablePath);
  const days = remainingDays(validUntil, referenceDate);
  if (days < MINIMUM_REMAINING_DAYS) {
    throw new Error(`O horário de Lisboa só é válido até ${validUntil}: faltam ${days} dias.`);
  }
  console.log(`Horário válido até ${validUntil}: faltam ${days} dias.`);
}

async function main([firstArgument, outputPath, dateArgument]) {
  const referenceDate = requireDate(dateArgument ?? todayInLisbon(), "data de referência");
  if (firstArgument === "--check-validity") {
    await checkValidity(outputPath ?? DEFAULT_OUTPUT, referenceDate);
    return;
  }
  if (!firstArgument) throw new Error("Indica a pasta do GTFS extraído.");

  const timetable = buildTimetable(firstArgument, referenceDate);
  writeFileSync(outputPath ?? DEFAULT_OUTPUT, renderTimetable(timetable));
  const [first] = timetable.periods;
  console.log(`Horário ${timetable.version}, válido de ${first.validFrom} a ${timetable.periods.at(-1).validUntil}.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
