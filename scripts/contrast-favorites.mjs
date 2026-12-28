// Cenários das páginas com favoritos medidas por check-contrast.mjs: favoritos guardados, hora fixa e tempos
// simulados, para os tempos "em breve" e "agora" aparecerem sempre. Sem efeitos ao importar.

// Elementos que têm de ser medidos numa página de favoritos, para a execução poder passar.
const REQUIRED_STATES = [
  { where: "strong.soon", label: "em breve" },
  { where: "strong.now", label: "agora" },
];

function favoritesDocument(stationCodes) {
  return {
    version: 1,
    groups: [{ id: "my-favorites", name: "Os meus favoritos", stationCodes }],
    ungroupedStationCodes: [],
    ungroupedStationDirections: {},
  };
}

function waitingRecord({ stopId, line, destination, seconds }) {
  return { stop_id: stopId, linha: line, destino: destination, tempoChegada1: String(seconds) };
}

// Três sentidos por estação, que são os que um favorito mostra: cada linha tem um "em breve" e um "agora".
const LISBON_WAITING_PAYLOAD = {
  resposta: [
    waitingRecord({ stopId: "MP", line: "Amarela", destination: "OD", seconds: 90 }),
    waitingRecord({ stopId: "MP", line: "Amarela", destination: "RA", seconds: 240 }),
    waitingRecord({ stopId: "MP", line: "Azul", destination: "RB", seconds: 0 }),
    waitingRecord({ stopId: "AM", line: "Verde", destination: "TE", seconds: 200 }),
    waitingRecord({ stopId: "AM", line: "Verde", destination: "CS", seconds: 45 }),
    waitingRecord({ stopId: "AM", line: "Vermelha", destination: "AP", seconds: 280 }),
    waitingRecord({ stopId: "SS", line: "Azul", destination: "SP", seconds: 210 }),
    waitingRecord({ stopId: "SS", line: "Vermelha", destination: "AP", seconds: 100 }),
    waitingRecord({ stopId: "SS", line: "Azul", destination: "RB", seconds: 480 }),
  ],
  codigo: "200",
};

// Os caminhos levam um fragmento para se distinguirem das mesmas páginas sem favoritos.
export const FAVORITES_SCENARIOS = {
  "/lisboa#favoritos": {
    storageKey: "metro-favorite-groups-lisbon",
    favorites: favoritesDocument(["MP", "AM", "SS"]),
    instant: "2026-01-15T12:00:00Z",
    waitingPayload: LISBON_WAITING_PAYLOAD,
    showsEstimates: false,
  },
  // O Porto só tem estimativas: a hora escolhida dá tempos "agora", "em breve" e normais em Trindade e 24 de Agosto.
  "/porto#favoritos": {
    storageKey: "metro-favorite-groups-porto",
    favorites: favoritesDocument(["P5726", "P5697"]),
    instant: "2026-01-15T12:04:00Z",
    waitingPayload: null,
    showsEstimates: true,
  },
};

/**
 * Descreve o que falta medir num cenário. Uma estimativa onde se esperam tempos reais também conta: o fundo é outro,
 * e a cor de cada linha ficaria por medir.
 */
export function scenarioProblems(scenario, { measuredPlaces, estimatedStationCount }) {
  const problems = REQUIRED_STATES
    .filter((state) => !measuredPlaces.has(state.where))
    .map((state) => `nenhum tempo "${state.label}" apareceu nos favoritos`);
  if (!scenario.showsEstimates && estimatedStationCount > 0) {
    problems.push(`${estimatedStationCount} favorito(s) com estimativas em vez dos tempos simulados`);
  }
  return problems;
}
