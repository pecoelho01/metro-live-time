import { describe, expect, it } from "vitest";
import type { Departure, DepartureGroup } from "@/app/(metro)/[network]/lib/departures";
import { toDirection, toLineStats } from "@/server/features/mcp/mcp.mapper";

function departure(wait: Pick<Departure, "seconds" | "minutes">): Departure {
  return {
    destination: "Rato",
    destinationCode: "RA",
    directionDestinationCode: "RA",
    line: "Amarela",
    vehicleId: "",
    time: null,
    source: "live",
    ...wait,
  };
}

function group(trains: Departure[]): DepartureGroup {
  return { directionKey: "Amarela toward-end", line: "Amarela", destination: "Rato", source: "live", trains };
}

describe("toDirection", () => {
  it.each([
    ["segundos", { seconds: 95, minutes: null }, 95, "1m 35s"],
    ["minutos", { seconds: null, minutes: 4 }, 240, "4m"],
    ["zero", { seconds: 0, minutes: null }, 0, "Agora"],
    ["sem tempo", { seconds: null, minutes: null }, null, "–"],
  ])("converte a espera em %s", (_label, wait, waitSeconds, text) => {
    const direction = toDirection(group([departure(wait)]));

    expect(direction.trains).toEqual([{ destination: "Rato", waitSeconds, wait: text }]);
  });

  it("não completa direções com menos de três comboios", () => {
    const trains = [departure({ seconds: 10, minutes: null }), departure({ seconds: 20, minutes: null })];

    expect(toDirection(group(trains)).trains).toHaveLength(2);
  });
});

describe("toLineStats", () => {
  const counts = { last24Hours: 0, last7Days: 1, last30Days: 2 };
  const summary = { ...counts, lines: { Azul: counts }, updatedAt: null };

  it("mantém zeros reais e formata o estado", () => {
    expect(toLineStats(["Azul"], [{ line: "Azul", value: " Ok" }], summary)).toEqual([
      { line: "Azul", status: "Operacional", interruptions: counts },
    ]);
  });

  it("usa null quando não há estado nem histórico", () => {
    const unavailable = [{ line: "Azul", status: null, interruptions: null }];

    expect(toLineStats(["Azul"], null, null)).toEqual(unavailable);
    expect(toLineStats(["Azul"], [{ line: "Azul", value: "" }], null)).toEqual(unavailable);
  });
});
