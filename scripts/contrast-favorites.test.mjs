import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_PAGES } from "./check-contrast-options.mjs";
import { FAVORITES_SCENARIOS, scenarioProblems } from "./contrast-favorites.mjs";

const SHOWN_DIRECTIONS_PER_STATION = 3;
const SOON_FROM_SECONDS = 3 * 60;
const SOON_UNTIL_SECONDS = 5 * 60;

function waitState(seconds) {
  if (seconds > SOON_UNTIL_SECONDS) return "normal";
  return seconds >= SOON_FROM_SECONDS ? "soon" : "now";
}

test("as páginas com favoritos são medidas por defeito", () => {
  for (const path of Object.keys(FAVORITES_SCENARIOS)) {
    assert.ok(DEFAULT_PAGES.includes(path), path);
  }
});

test("Lisboa mostra \"em breve\" e \"agora\" nas quatro linhas, além de um tempo normal", () => {
  const { favorites, waitingPayload } = FAVORITES_SCENARIOS["/lisboa#favoritos"];
  const records = waitingPayload.resposta;

  for (const line of ["Amarela", "Azul", "Verde", "Vermelha"]) {
    const states = records.filter((record) => record.linha === line).map((record) => waitState(Number(record.tempoChegada1)));
    assert.ok(states.includes("soon") && states.includes("now"), line);
  }
  assert.ok(records.some((record) => record.tempoChegada1 === "0"));
  assert.ok(records.some((record) => waitState(Number(record.tempoChegada1)) === "normal"));
  for (const stationCode of favorites.groups[0].stationCodes) {
    const stationRecords = records.filter((record) => record.stop_id === stationCode);
    assert.equal(stationRecords.length, SHOWN_DIRECTIONS_PER_STATION, stationCode);
  }
});

test("indica os estados que ficaram por medir", () => {
  const scenario = FAVORITES_SCENARIOS["/porto#favoritos"];
  const problemsFor = (places) => scenarioProblems(scenario, { measuredPlaces: new Set(places), estimatedStationCount: 2 });

  assert.deepEqual(problemsFor(["strong.soon", "strong.now"]), []);
  assert.match(problemsFor(["strong.now"]).join(), /"em breve"/);
  assert.equal(problemsFor([]).length, 2);
});

test("em Lisboa, uma estimativa em vez dos tempos simulados é um problema", () => {
  const scenario = FAVORITES_SCENARIOS["/lisboa#favoritos"];
  const measuredPlaces = new Set(["strong.soon", "strong.now"]);

  assert.deepEqual(scenarioProblems(scenario, { measuredPlaces, estimatedStationCount: 0 }), []);
  assert.match(scenarioProblems(scenario, { measuredPlaces, estimatedStationCount: 1 }).join(), /estimativas/);
});
