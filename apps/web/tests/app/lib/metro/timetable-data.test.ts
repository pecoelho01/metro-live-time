import { describe, expect, it } from "vitest";
import { createDepartureGroups, expectedDepartureGroupCount } from "@/app/(metro)/[network]/lib/departures";
import { getNetworkById } from "@/app/lib/metro/config";
import { lisbonTimetable } from "@/app/lib/metro/lisbon/timetable-data";
import { serviceDayType } from "@/app/lib/metro/timetable";
import type { DayType, TimetablePeriod } from "@/app/lib/metro/types";

// O script que gera a tabela compara todas as partidas com o GTFS. Aqui só se confirma o que tem de ser verdade em
// qualquer horário, para uma tabela nova não obrigar a corrigir valores à mão.
const DAY_MS = 24 * 60 * 60 * 1_000;
const lisbon = getNetworkById("lisbon");
const { periods } = lisbonTimetable;

/** Meio-dia UTC, que em Lisboa é 12:00 ou 13:00. */
function noon(date: string): Date {
  return new Date(`${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6)}T12:00:00Z`);
}

function dateAfter(date: string, days: number): string {
  return new Date(noon(date).getTime() + days * DAY_MS).toISOString().slice(0, 10).replaceAll("-", "");
}

function firstDate({ validFrom, validUntil }: TimetablePeriod, dayType: DayType): string | undefined {
  for (let date = validFrom; date <= validUntil; date = dateAfter(date, 1)) {
    if (serviceDayType(lisbonTimetable, date) === dayType) return date;
  }
}

describe("horário de Lisboa gerado", () => {
  it("tem os períodos seguidos, sem dias em falta", () => {
    expect(periods).not.toHaveLength(0);
    for (const [index, period] of periods.entries()) {
      expect(period.validFrom <= period.validUntil).toBe(true);
      if (index > 0) expect(period.validFrom).toBe(dateAfter(periods[index - 1].validUntil, 1));
    }
  });

  it.each(periods.flatMap((period) => (
    (["weekday", "weekend"] as const).map((dayType) => ({ validFrom: period.validFrom, dayType, date: firstDate(period, dayType) }))
  )))("tem três comboios em cada sentido de todas as estações ($dayType, desde $validFrom)", ({ date }) => {
    // Um período curto pode não ter os dois tipos de dia.
    if (!date) return;

    for (const station of lisbon.stations) {
      const groups = createDepartureGroups([], station, lisbon, noon(date));

      expect(groups, station.name).toHaveLength(expectedDepartureGroupCount(station, lisbon));
      expect(groups.map((group) => group.trains.length), station.name).toEqual(groups.map(() => 3));
    }
  });
});
