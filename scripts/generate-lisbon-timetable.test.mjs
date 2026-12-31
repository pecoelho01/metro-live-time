import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { lisbonLineRoutes } from "../apps/web/src/app/lib/metro/lisbon/data.ts";
import {
  buildTimetable,
  parseCsv,
  remainingDays,
  renderTimetable,
  todayInLisbon,
  verifyPeriod,
} from "./generate-lisbon-timetable.mjs";

const SCRIPT = fileURLToPath(new URL("./generate-lisbon-timetable.mjs", import.meta.url));
const REFERENCE_DATE = "20260115";
const directories = [];

after(() => {
  for (const directory of directories) rmSync(directory, { recursive: true, force: true });
});

/** Um GTFS mínimo e válido: em cada linha, uma viagem por sentido, em dias úteis e ao fim de semana. */
function minimalFeed() {
  const trips = [];
  const stopTimes = [];
  const stations = new Set();
  for (const [routeId, line] of [["A", "Azul"], ["B", "Amarela"], ["C", "Verde"], ["D", "Vermelha"]]) {
    for (const [direction, route] of [lisbonLineRoutes[line], [...lisbonLineRoutes[line]].reverse()].entries()) {
      for (const service of ["util", "fds"]) {
        const tripId = `${routeId}${direction}${service}`;
        trips.push(`${routeId},${service},${tripId}`);
        route.forEach((code, index) => {
          stations.add(code);
          const minutes = String(index).padStart(2, "0");
          stopTimes.push(`${tripId},24:${minutes}:00,${code}1,${index + 1}`);
        });
      }
    }
  }

  return {
    calendar: [
      "service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date",
      "antigo,1,1,1,1,1,0,0,20250101,20251231",
      "util,1,1,1,1,1,0,0,20260101,20261231",
      "fds,0,0,0,0,0,1,1,20260101,20261231",
    ],
    calendar_dates: [
      "service_id,date,exception_type",
      "fds,20261224,1",
      "util,20261224,2",
    ],
    trips: ["route_id,service_id,trip_id", ...trips],
    // O nome com vírgula e aspas confirma que o CSV não é partido pelas vírgulas.
    stops: [
      "stop_id,stop_name,parent_station",
      ...[...stations].flatMap((code) => [`${code},"Estação, ""${code}""",`, `${code}1,${code},${code}`]),
    ],
    stop_times: ["trip_id,departure_time,stop_id,stop_sequence", ...stopTimes],
    feed_info: ["feed_version", "1.2.3"],
  };
}

function writeFeed(feed) {
  const directory = mkdtempSync(join(tmpdir(), "horario-"));
  directories.push(directory);
  for (const [name, lines] of Object.entries(feed)) {
    // Com BOM e fins de linha do Windows, como alguns ficheiros do GTFS.
    writeFileSync(join(directory, `${name}.txt`), `\uFEFF${lines.join("\r\n")}\r\n`);
  }
  return directory;
}

function replaceLine(feed, name, search, replacement) {
  const index = feed[name].findIndex((line) => line.includes(search));
  assert.notEqual(index, -1, `linha não encontrada: ${search}`);
  feed[name][index] = feed[name][index].replace(search, replacement);
}

test("lê aspas, vírgulas, BOM e fins de linha do Windows", () => {
  assert.deepEqual(parseCsv("\uFEFFa,b\r\n\"1,\"\"x\"\"\",\r\n"), [{ a: "1,\"x\"", b: "" }]);
});

test("gera a tabela do serviço em vigor, sem a última paragem como partida", () => {
  const timetable = buildTimetable(writeFeed(minimalFeed()), REFERENCE_DATE);

  assert.equal(timetable.version, "1.2.3");
  assert.equal(timetable.periods.length, 1);
  const [period] = timetable.periods;
  assert.equal(period.validFrom, "20260101");
  assert.equal(period.validUntil, "20261231");
  assert.deepEqual(period.exceptions, { 20261224: "weekend" });
  assert.equal(period.routes.length, 8);
  const azul = period.routes.find((route) => route.line === "Azul" && route.stations.startsWith("RB "));
  assert.equal(azul.stations, lisbonLineRoutes.Azul.join(" "));
  assert.equal(azul.offsets.split(" ").length, lisbonLineRoutes.Azul.length - 1);
  assert.equal(azul.weekday, "86400");
  assert.equal(azul.weekend, "86400");
});

test("aceita um GTFS sem calendar_dates.txt", () => {
  const feed = minimalFeed();
  delete feed.calendar_dates;

  assert.deepEqual(buildTimetable(writeFeed(feed), REFERENCE_DATE).periods[0].exceptions, {});
});

test("ordena as partidas e as paragens, qualquer que seja a ordem no GTFS", () => {
  const feed = minimalFeed();
  const trip = feed.stop_times.filter((line) => line.startsWith("A0util,"));
  // Mais 10 e mais 5 minutos do que a viagem original.
  for (const [id, delay] of [["tarde", 10], ["cedo", 5]]) {
    feed.trips.push(`A,util,${id}`);
    feed.stop_times.push(...trip.map((line) => line.replace("A0util", id).replace(/24:(\d\d)/, (_match, minutes) => (
      `24:${String(Number(minutes) + delay).padStart(2, "0")}`
    ))));
  }
  const [header, ...stopTimes] = feed.stop_times;
  feed.stop_times = [header, ...stopTimes.reverse()];

  const { routes } = buildTimetable(writeFeed(feed), REFERENCE_DATE).periods[0];

  const azul = routes.find((route) => route.line === "Azul" && route.stations.startsWith("RB "));
  assert.equal(azul.weekday, "86400 300 300");
  assert.equal(azul.offsets.split(" ").slice(0, 3).join(" "), "0 60 120");
});

test("ignora as exceções fora do período", () => {
  const feed = minimalFeed();
  feed.calendar_dates.push("antigo,20251224,2");

  assert.deepEqual(buildTimetable(writeFeed(feed), REFERENCE_DATE).periods[0].exceptions, { 20261224: "weekend" });
});

/** O mesmo GTFS, com um horário novo a partir de 1 de março. */
function changingFeed() {
  const feed = minimalFeed();
  feed.calendar = feed.calendar.map((line) => line.replace("20261231", "20260228"));
  feed.calendar.push("novo-util,1,1,1,1,1,0,0,20260301,20261231", "novo-fds,0,0,0,0,0,1,1,20260301,20261231");
  feed.calendar_dates = feed.calendar_dates.map((line) => line.replace(/^(util|fds)/, "novo-$1"));
  for (const line of feed.trips.slice(1)) {
    const [route, service, trip] = line.split(",");
    feed.trips.push(`${route},novo-${service},novo-${trip}`);
  }
  feed.stop_times.push(...feed.stop_times.slice(1).map((line) => `novo-${line.replace(",24:", ",25:")}`));
  return feed;
}

test("inclui o horário seguinte logo que é publicado e conta a validade até ao fim dele", () => {
  const directory = writeFeed(changingFeed());
  const output = join(directory, "tabela.ts");
  const { periods } = buildTimetable(directory, "20260220");

  assert.deepEqual(periods.map(({ validFrom, validUntil }) => [validFrom, validUntil]), [
    ["20260101", "20260228"],
    ["20260301", "20261231"],
  ]);
  assert.deepEqual(periods.map(({ exceptions }) => exceptions), [{}, { 20261224: "weekend" }]);
  assert.deepEqual(periods.map(({ routes }) => routes[0].weekday), ["86400", "90000"]);
  assert.equal(buildTimetable(directory, "20260301").periods.length, 1);

  execFileSync(process.execPath, [SCRIPT, directory, output, "20260220"]);
  assert.equal(spawnSync(process.execPath, [SCRIPT, "--check-validity", output, "20260220"]).status, 0);
});

test("falha quando há dias sem horário entre dois períodos", () => {
  const feed = changingFeed();
  feed.calendar = feed.calendar.map((line) => line.replace("20260301", "20260303"));

  assert.throws(() => buildTimetable(writeFeed(feed), "20260220"), /Não há serviço de dias úteis entre 20260301 e 20260302/);
});

test("a confirmação com o GTFS deteta uma partida diferente", () => {
  const stations = new Map([["RB1", "RB"], ["AS1", "AS"]]);
  const trip = { route_id: "A", service_id: "util", trip_id: "1" };
  const records = [
    { stop_id: "RB1", stop_sequence: "1", departure_time: "10:00:00" },
    { stop_id: "AS1", stop_sequence: "2", departure_time: "10:02:00" },
  ];
  const verify = (weekday) => verifyPeriod(
    { routes: [{ line: "Azul", stations: "RB AS", offsets: "0", weekday, weekend: "" }] },
    [{ trip, records, stations }],
    new Map([["util", "weekday"]]),
  );

  assert.doesNotThrow(() => verify("36000"));
  assert.throws(() => verify("36060"), /não coincide com o GTFS em 2 partidas/);
  assert.throws(() => verify("36000 60"), /não coincide com o GTFS em 1 partidas/);
});

test("o ficheiro gerado é sempre igual, sem data de geração, qualquer que seja a data de referência", () => {
  const directory = writeFeed(minimalFeed());
  const first = renderTimetable(buildTimetable(directory, REFERENCE_DATE));

  assert.equal(renderTimetable(buildTimetable(directory, "20261101")), first);
  assert.match(first, /Não editar/);
  assert.match(first, /validUntil: "20261231"/);
});

const INVALID_FEEDS = [
  ["uma estação desconhecida", (feed) => replaceLine(feed, "stops", "RB1,RB,RB", "RB1,RB,XX"), /Estação desconhecida/],
  ["uma paragem desconhecida", (feed) => replaceLine(feed, "stop_times", "RB1", "ZZ9"), /Paragem desconhecida/],
  ["uma linha desconhecida", (feed) => replaceLine(feed, "trips", "A,util", "Z,util"), /Linha desconhecida/],
  ["um sentido sem comboios", (feed) => {
    feed.trips = feed.trips.filter((line) => !line.endsWith("A0util"));
  }, /Não há comboios da linha Azul/],
  ["um serviço que não é de dias úteis nem de fim de semana", (feed) => {
    replaceLine(feed, "calendar", "util,1,1,1,1,1,0,0", "util,1,1,1,1,0,0,0");
  }, /não é de dias úteis nem de fim de semana/],
  ["uma exceção que não é um horário completo", (feed) => {
    replaceLine(feed, "calendar_dates", "util,20261224,2", "util,20261223,2");
  }, /não corresponde ao horário/],
  ["uma hora ilegível", (feed) => replaceLine(feed, "stop_times", "24:00:00", "24h00"), /Hora inválida/],
  ["uma partida fora do dia de serviço", (feed) => replaceLine(feed, "stop_times", "24:00:00", "01:00:00"), /fora do dia/],
  ["uma exceção com um serviço desconhecido", (feed) => {
    feed.calendar_dates.push("especial,20260610,1");
  }, /fora do calendário em vigor: especial/],
  ["uma partida depois das 27:00", (feed) => {
    // A penúltima paragem é a última partida da viagem.
    replaceLine(feed, "stop_times", "24:16:00,TP1", "27:30:00,TP1");
  }, /fora do dia/],
  ["horas que andam para trás", (feed) => replaceLine(feed, "stop_times", "24:01:00", "24:59:00"), /andam para trás/],
  ["uma viagem que muda de sentido", (feed) => {
    // A segunda paragem passa a ser uma das últimas da linha.
    replaceLine(feed, "stop_times", "AS1", "TP1");
  }, /não segue um sentido/],
  ["uma viagem com uma só paragem", (feed) => {
    feed.trips.push("A,util,curta");
    feed.stop_times.push("curta,24:00:00,RB1,1");
  }, /pelo menos duas paragens/],
  ["um tipo de exceção inválido", (feed) => {
    replaceLine(feed, "calendar_dates", "fds,20261224,1", "fds,20261224,3");
  }, /Tipo de exceção inválido/],
  ["uma data impossível", (feed) => replaceLine(feed, "calendar", "20261231", "20261340"), /Data inválida/],
  ["uma versão com texto inesperado", (feed) => replaceLine(feed, "feed_info", "1.2.3", "\"1; rm -rf\""), /Versão/],
  ["um ficheiro em falta", (feed) => {
    delete feed.stop_times;
  }, /Falta o ficheiro stop_times/],
  ["frequencies.txt", (feed) => {
    feed.frequencies = ["trip_id", "x"];
  }, /frequencies/],
];

for (const [description, breakFeed, message] of INVALID_FEEDS) {
  test(`falha com ${description} e não escreve o ficheiro`, () => {
    const feed = minimalFeed();
    breakFeed(feed);
    const directory = writeFeed(feed);
    const output = join(directory, "tabela.ts");

    const run = spawnSync(process.execPath, [SCRIPT, directory, output, REFERENCE_DATE], { encoding: "utf8" });

    assert.equal(run.status, 1);
    assert.match(run.stderr, message);
    assert.equal(existsSync(output), false);
  });
}

test("falha quando não há serviço na data de referência", () => {
  assert.throws(() => buildTimetable(writeFeed(minimalFeed()), "20270101"), /Não há serviço em 20270101/);

  const future = minimalFeed();
  future.calendar = future.calendar.filter((line) => !line.startsWith("antigo"));
  assert.throws(() => buildTimetable(writeFeed(future), "20251231"), /Não há serviço em 20251231/);
});

test("usa a data de Lisboa como data de referência", () => {
  assert.equal(todayInLisbon(new Date("2026-07-15T23:30:00Z")), "20260716");
  assert.equal(todayInLisbon(new Date("2026-01-15T23:30:00Z")), "20260115");
});

test("a verificação de validade falha com menos de 30 dias", () => {
  const directory = writeFeed(minimalFeed());
  const output = join(directory, "tabela.ts");
  execFileSync(process.execPath, [SCRIPT, directory, output, REFERENCE_DATE]);
  const check = (date) => spawnSync(process.execPath, [SCRIPT, "--check-validity", output, date], { encoding: "utf8" });

  assert.equal(remainingDays("20261231", "20261201"), 30);
  assert.equal(check("20261201").status, 0);
  const expiring = check("20261202");
  assert.equal(expiring.status, 1);
  assert.match(expiring.stderr, /faltam 29 dias/);
});
