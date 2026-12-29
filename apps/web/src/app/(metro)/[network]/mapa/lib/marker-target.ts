/** Ao longe, um toque até esta distância do centro de uma estação é para ela, mesmo com comboios por cima. */
const STATION_PRIORITY_RADIUS_PX = 14;

export interface MarkerCandidate {
  kind: "station" | "train";
  /** Do ponto tocado ao centro do marcador, em píxeis. */
  distance: number;
}

/** Escolhe o alvo de um toque entre os marcadores que estão nesse ponto, dados do de cima para o de baixo. */
export function chooseMarkerTarget<Candidate extends MarkerCandidate>(
  candidates: Candidate[],
  isZoomedOut: boolean,
): Candidate | null {
  if (isZoomedOut) {
    const nearbyStations = candidates.filter((candidate) => (
      candidate.kind === "station" && candidate.distance <= STATION_PRIORITY_RADIUS_PX
    ));
    if (nearbyStations.length > 0) {
      return closestCandidate(nearbyStations);
    }
  }

  return closestCandidate(candidates);
}

/** Em empate ganha a estação e depois o que está por cima (a ordenação mantém a ordem recebida). */
function closestCandidate<Candidate extends MarkerCandidate>(candidates: Candidate[]): Candidate | null {
  const sorted = candidates.slice().sort((left, right) => (
    left.distance - right.distance || Number(right.kind === "station") - Number(left.kind === "station")
  ));

  return sorted[0] ?? null;
}
