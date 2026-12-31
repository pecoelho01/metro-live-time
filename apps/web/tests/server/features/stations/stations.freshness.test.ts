import { describe, expect, it } from "vitest";
import { hasFreshTimestamp, stationCodeFromRecord } from "@/server/features/stations/stations.freshness";

describe("frescura dos tempos de espera", () => {
  it("normaliza o código da estação", () => {
    expect(stationCodeFromRecord({ stop_id: " mp " })).toBe("MP");
    expect(stationCodeFromRecord({})).toBe("");
  });

  it.each([
    ["inverno", "2026-01-15T12:00:00Z", "20260115120000"],
    ["verão", "2026-07-15T12:00:00Z", "20260715130000"],
  ])("compara com a hora de Lisboa no %s", (_season, now, hora) => {
    expect(hasFreshTimestamp({ hora }, new Date(now))).toBe(true);
  });

  it("compara uma hora da véspera depois da meia-noite", () => {
    expect(hasFreshTimestamp({ hora: "20260114235800" }, new Date("2026-01-15T00:01:00Z"))).toBe(true);
  });

  it.each([
    ["no limite dos 5 minutos", "20260115115500", true],
    ["com mais de 5 minutos", "20260115115459", false],
    ["ilegível", "12:00", false],
    ["em falta", undefined, false],
  ])("avalia uma hora %s", (_description, hora, expected) => {
    expect(hasFreshTimestamp({ hora }, new Date("2026-01-15T12:00:00Z"))).toBe(expected);
  });
});
