import { describe, expect, it } from "vitest";
import { averageHeadwaySeconds, lisbonServiceClock, serviceDayType, upcomingDepartures } from "@/app/lib/metro/timetable";
import type { Timetable } from "@/app/lib/metro/types";

// Dois comboios de A a C às 10:00 e às 10:10 e um reforço que só vai de A a B às 10:05. Ao fim de semana, um às 11:00.
const timetable: Timetable = {
  version: "teste",
  periods: [{
    validFrom: "20260101",
    validUntil: "20261231",
    exceptions: { "20261224": "weekend", "20260101": "weekday" },
    routes: [
      { line: "Azul", stations: "A B C", offsets: "0 60", weekday: "36000 600", weekend: "39600" },
      { line: "Azul", stations: "A B", offsets: "0", weekday: "36300", weekend: "" },
    ],
  }],
};

describe("relógio do dia de serviço", () => {
  it.each([
    ["no inverno", "2026-01-15T12:00:00Z", "20260115", 12 * 3600],
    ["no verão", "2026-07-15T11:00:00Z", "20260715", 12 * 3600],
    ["antes das 03:00", "2026-01-17T00:30:00Z", "20260116", 24 * 3600 + 30 * 60],
    ["às 03:00", "2026-01-17T03:00:00Z", "20260117", 3 * 3600],
    ["na passagem do ano", "2027-01-01T02:59:59Z", "20261231", 27 * 3600 - 1],
  ])("usa a hora de Lisboa %s, com o processo em UTC", (_when, instant, date, seconds) => {
    const previousTimezone = process.env.TZ;
    process.env.TZ = "UTC";

    try {
      expect(lisbonServiceClock(new Date(instant))).toEqual({ date, seconds });
    } finally {
      if (previousTimezone === undefined) delete process.env.TZ;
      else process.env.TZ = previousTimezone;
    }
  });
});

describe("tipo de dia", () => {
  it.each([
    ["quinta-feira", "20260115", "weekday"],
    ["sábado", "20260117", "weekend"],
    ["domingo", "20260118", "weekend"],
    ["Sexta-feira Santa", "20260403", "weekend"],
    ["Sexta-feira Santa de 2027", "20270326", "weekend"],
    ["véspera da Sexta-feira Santa", "20260402", "weekday"],
    ["25 de abril de 2025", "20250425", "weekend"],
    ["1 de maio", "20260501", "weekend"],
    ["Corpo de Deus", "20260604", "weekend"],
    ["10 de junho", "20260610", "weekend"],
    ["Santo António de 2028", "20280613", "weekend"],
    ["15 de agosto de 2025", "20250815", "weekend"],
    ["5 de outubro", "20261005", "weekend"],
    ["1 de novembro de 2027", "20271101", "weekend"],
    ["1 de dezembro", "20261201", "weekend"],
    ["8 de dezembro", "20261208", "weekend"],
    ["Natal de 2025", "20251225", "weekend"],
    ["1 de janeiro", "20270101", "weekend"],
    ["Carnaval, que não é feriado obrigatório", "20260217", "weekday"],
    ["exceção da tabela num dia útil", "20261224", "weekend"],
    ["exceção que prevalece sobre um feriado", "20260101", "weekday"],
  ])("%s (%s) usa o horário %s", (_name, date, dayType) => {
    expect(serviceDayType(timetable, date)).toBe(dayType);
  });
});

describe("partidas da tabela", () => {
  it("junta os percursos por ordem e não conta a chegada ao destino como partida", () => {
    const now = new Date("2026-01-15T10:00:00Z");

    expect(upcomingDepartures(timetable, "Azul", "A", now).departures).toEqual([
      { time: 36_000, destinationCode: "C", nextStationCode: "B" },
      { time: 36_300, destinationCode: "B", nextStationCode: "B" },
      { time: 36_600, destinationCode: "C", nextStationCode: "B" },
    ]);
    expect(upcomingDepartures(timetable, "Azul", "B", now).departures.map(({ time }) => time)).toEqual([36_060, 36_660]);
    expect(upcomingDepartures(timetable, "Azul", "C", now).departures).toEqual([]);
  });

  it("continua a ser usada fora do período de validade", () => {
    const beforeValidity = new Date("2025-01-15T10:00:00Z");

    expect(upcomingDepartures(timetable, "Azul", "A", beforeValidity).departures).toHaveLength(3);
  });
});

describe("mudança de horário", () => {
  const [current] = timetable.periods;
  const nextRoute = { ...current.routes[0], weekday: "43200", weekend: "43200" };
  const changing: Timetable = {
    version: "teste",
    periods: [
      { ...current, validUntil: "20260119" },
      { validFrom: "20260120", validUntil: "20261231", exceptions: { "20260121": "weekend" }, routes: [nextRoute] },
    ],
  };

  function firstDeparture(instant: string) {
    return upcomingDepartures(changing, "Azul", "A", new Date(instant)).departures[0]?.time;
  }

  it("usa o horário novo a partir do dia de serviço em que começa", () => {
    expect(firstDeparture("2026-01-19T08:00:00Z")).toBe(36_000);
    // Às 02:59 ainda é o dia de serviço anterior, já sem comboios.
    expect(firstDeparture("2026-01-20T02:59:00Z")).toBeUndefined();
    expect(firstDeparture("2026-01-20T03:00:00Z")).toBe(43_200);
  });

  it("usa as exceções do próprio período", () => {
    expect(serviceDayType(changing, "20260121")).toBe("weekend");
    expect(serviceDayType(changing, "20261224")).toBe("weekday");
  });

  it("depois do fim continua a usar o último horário", () => {
    expect(firstDeparture("2028-01-19T08:00:00Z")).toBe(43_200);
  });
});

describe("intervalo médio na hora atual", () => {
  it("é a média dos intervalos de todas as estações, com o reforço só onde passa", () => {
    // Na estação A há dois intervalos de 5 minutos; na B, um de 10.
    expect(averageHeadwaySeconds(timetable, "Azul", new Date("2026-01-15T10:05:00Z"))).toBe(400);
  });

  it("conta só os intervalos que terminam nesta hora", () => {
    // Partidas às 09:35, 09:55, 10:05, 10:25 e 11:05: na hora das 10, os intervalos são de 10 e 20 minutos.
    const route = { line: "Azul", stations: "A B", offsets: "0", weekday: "34500 1200 600 1200 2400", weekend: "" };
    const uneven: Timetable = { version: "teste", periods: [{ ...timetable.periods[0], routes: [route] }] };

    expect(averageHeadwaySeconds(uneven, "Azul", new Date("2026-01-15T10:00:00Z"))).toBe(900);
  });

  it("não existe depois do último comboio, mesmo dentro da mesma hora", () => {
    expect(averageHeadwaySeconds(timetable, "Azul", new Date("2026-01-15T10:11:00Z"))).toBe(400);
    expect(averageHeadwaySeconds(timetable, "Azul", new Date("2026-01-15T10:12:00Z"))).toBeNull();
  });

  it("não existe numa hora sem comboios", () => {
    expect(averageHeadwaySeconds(timetable, "Azul", new Date("2026-01-15T14:00:00Z"))).toBeNull();
  });
});
