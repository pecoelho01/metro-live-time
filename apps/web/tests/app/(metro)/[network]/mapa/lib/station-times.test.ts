import { describe, expect, it } from "vitest";
import { createDepartureGroups } from "@/app/(metro)/[network]/lib/departures";
import { stationTimes, type StationTimes } from "@/app/(metro)/[network]/mapa/lib/station-times";
import { getNetworkById } from "@/app/lib/metro/config";
import { waitingPayloadForStation } from "@/app/lib/metro/waiting";
import fullNetworkWaiting from "../../../../../e2e/fixtures/data/lisboa/waiting-rede-completa.json";

const network = getNetworkById("lisbon");
const noon = new Date("2026-01-15T12:00:00Z").getTime();
const night = new Date("2026-01-15T03:00:00Z").getTime();

function station(code: string) {
  const found = network.stations.find((candidate) => candidate.code === code);
  if (!found) throw new Error(`Estação ${code} em falta`);
  return found;
}

const payload = {
  resposta: [{ stop_id: "MP", linha: "Amarela", destino: "OD", comboio: "1A", tempoChegada1: "89", comboio2: "2A", tempoChegada2: "389", comboio3: "3A", tempoChegada3: "689" }],
};

function directions(times: StationTimes, line: string) {
  if (times.isClosed) throw new Error("A estação não devia estar fechada");
  return times.lines.find((candidate) => candidate.line === line)?.directions ?? [];
}

/** Pelo sentido e não pelo destino: no horário oficial há comboios que terminam a meio da linha. */
function toOdivelas(times: StationTimes) {
  const direction = directions(times, "Amarela").find((candidate) => candidate.directionKey === "Amarela toward-start");
  if (!direction) throw new Error("Sentido Odivelas em falta");
  return direction;
}

function timesAfter(seconds: number) {
  return stationTimes(payload, station("MP"), network, { fetchedAt: noon, now: noon + seconds * 1_000 });
}

describe("tempos de uma estação no mapa", () => {
  it("numa correspondência mostra os quatro sentidos, por linha e sempre pela mesma ordem", () => {
    const times = stationTimes(fullNetworkWaiting, station("AM"), network, { fetchedAt: noon, now: noon });

    expect(times.isClosed).toBe(false);
    const lines = times.isClosed ? [] : times.lines;
    expect(lines.map((line) => line.line)).toEqual(station("AM").lines);
    for (const { directions: lineDirections } of lines) {
      expect(lineDirections).toHaveLength(2);
      const keys = lineDirections.map((direction) => direction.directionKey);
      expect(keys).toEqual([...keys].sort());
      expect(lineDirections.every((direction) => direction.departures.length <= 2)).toBe(true);
    }
  });

  it("dá os mesmos tempos que a página da estação, incluindo as viagens de regresso", () => {
    const times = stationTimes(fullNetworkWaiting, station("AM"), network, { fetchedAt: noon, now: noon });
    const pageGroups = createDepartureGroups(waitingPayloadForStation(fullNetworkWaiting, "AM"), station("AM"), network, new Date(noon));

    for (const group of pageGroups) {
      const direction = directions(times, group.line).find((candidate) => candidate.directionKey === group.directionKey);
      expect(direction?.departures).toEqual(group.trains.slice(0, 2));
    }
  });

  it("no terminal, o mesmo comboio previsto nos dois cais conta uma só vez", () => {
    const [direction] = directions(
      stationTimes(fullNetworkWaiting, station("CS"), network, { fetchedAt: noon, now: noon }),
      "Verde",
    );

    expect(direction.departures.map((departure) => departure.vehicleId)).toEqual(["26C", "27C"]);
  });

  it("desconta a idade da resposta e mantém Agora enquanto o comboio está na estação", () => {
    expect(toOdivelas(timesAfter(30)).departures.map((departure) => departure.seconds)).toEqual([59, 359]);
    expect(toOdivelas(timesAfter(109)).departures.map((departure) => departure.seconds)).toEqual([0, 280]);
    expect(toOdivelas(timesAfter(110)).departures.map((departure) => departure.seconds)).toEqual([279, 579]);
  });

  it("um sentido sem partidas por passar volta ao horário e é marcado como estimado", () => {
    const direction = toOdivelas(timesAfter(20 * 60));

    expect(direction.source).toBe("estimated");
    expect(direction.departures[0].seconds).toBeGreaterThanOrEqual(0);
  });

  it("de madrugada sem tempo real diz que o metro está encerrado", () => {
    expect(stationTimes({ resposta: [] }, station("MP"), network, { fetchedAt: night, now: night }))
      .toEqual({ isClosed: true });
    expect(stationTimes(null, station("MP"), network, { fetchedAt: 0, now: night })).toEqual({ isClosed: true });
  });

  it("com a circulação encerrada segundo a API, diz que o metro está encerrado mesmo ao meio-dia", () => {
    expect(stationTimes({ resposta: [], isClosed: true }, station("MP"), network, { fetchedAt: noon, now: noon }))
      .toEqual({ isClosed: true });
  });

  it("sem resposta mostra só estimativas", () => {
    const times = stationTimes(null, station("MP"), network, { fetchedAt: 0, now: noon });
    const allDirections = ["Amarela", "Azul"].flatMap((line) => directions(times, line));

    expect(allDirections).toHaveLength(4);
    expect(allDirections.every((direction) => direction.source === "estimated")).toBe(true);
  });
});
