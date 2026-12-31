import { describe, expect, it } from "vitest";
import {
  liveDataStatus,
  liveStatusMessage,
  liveTimesNotice,
  liveUpdateLabel,
} from "@/app/(metro)/[network]/mapa/lib/live-data-status";
import { getNetworkById } from "@/app/lib/metro/config";

const network = getNetworkById("lisbon");
// Meio-dia e três da manhã em Lisboa, no inverno (UTC+0).
const noon = new Date("2026-01-15T12:00:00Z");
const night = new Date("2026-01-15T03:00:00Z");
// Fim do serviço: já há estações fechadas, mas não todas.
const lastTrains = new Date("2026-01-15T01:10:00Z");
const loaded = { loading: false, error: false, isClosed: false, updatedAt: noon, trainCount: 3, network };

describe("estado dos dados em tempo real do mapa", () => {
  it.each([
    ["loading", { loading: true, updatedAt: null, trainCount: 0 }],
    ["unavailable", { error: true, updatedAt: null, trainCount: 0 }],
    ["stale", { error: true }],
    ["expired", { error: true, trainCount: 0 }],
    ["live", {}],
    ["empty", { trainCount: 0 }],
    ["empty", { trainCount: 0, updatedAt: lastTrains }],
    ["closed", { trainCount: 0, updatedAt: night }],
    ["closed", { isClosed: true, trainCount: 0 }],
    ["expired", { isClosed: true, error: true, trainCount: 0 }],
  ])("fica %s", (status, changes) => {
    expect(liveDataStatus({ ...loaded, ...changes })).toBe(status);
  });

  it("os cartões só avisam com dados antigos ou sem dados", () => {
    expect(liveTimesNotice("stale", noon)).toMatch(/^Sem tempo real\. Tempos calculados com os dados das \d{2}:00\.$/);
    expect(liveTimesNotice("unavailable", null)).toBe("Sem tempo real. Tempos estimados pelo horário.");
    expect(liveTimesNotice("expired", noon)).toBe(liveTimesNotice("stale", noon));
    for (const status of ["loading", "live", "empty", "closed"] as const) {
      expect(liveTimesNotice(status, noon)).toBeNull();
    }
  });

  it.each([["live", /com os dados das/], ["estimated", /pelo horário/]] as const)(
    "com dados antigos, uma estação com tempos %s diz de onde eles vêm",
    (source, message) => {
      const directions = [{ directionKey: "od", destination: "Odivelas", source, departures: [] }];

      expect(liveTimesNotice("expired", noon, { isClosed: false, lines: [{ line: "Amarela", directions }] })).toMatch(message);
    },
  );

  it("tem um texto próprio em cada estado", () => {
    expect(liveStatusMessage("loading", null, 0)).toBe("A carregar comboios em tempo real…");
    expect(liveStatusMessage("unavailable", null, 0)).toBe("Não foi possível carregar os comboios em tempo real.");
    expect(liveStatusMessage("stale", noon, 3)).toMatch(/^Sem tempo real\. Dados das \d{2}:00, com posições estimadas\.$/);
    expect(liveStatusMessage("expired", noon, 0)).toMatch(/^Sem tempo real\. Últimos dados das \d{2}:00\.$/);
    expect(liveStatusMessage("empty", noon, 0)).toBe("Sem comboios de momento.");
    expect(liveStatusMessage("closed", night, 0)).toBe("Metro encerrado.");
    expect(liveStatusMessage("live", noon, 3)).toBe("3 comboios visíveis");
    expect(liveUpdateLabel("loading", null)).toBe("A ligar ao tempo real");
    expect(liveUpdateLabel("unavailable", null)).toBe("Não foi possível atualizar");
    expect(liveUpdateLabel("stale", noon)).toMatch(/^Dados das \d{2}:00$/);
    expect(liveUpdateLabel("expired", noon)).toBe(liveUpdateLabel("stale", noon));
    for (const status of ["live", "empty", "closed"] as const) {
      expect(liveUpdateLabel(status, noon)).toMatch(/^Atualizado às \d{2}:00$/);
    }
  });
});
