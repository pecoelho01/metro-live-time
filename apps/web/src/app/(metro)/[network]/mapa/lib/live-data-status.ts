import { isMetroClosed } from "@/app/(metro)/[network]/lib/departures";
import type { StationTimes } from "@/app/(metro)/[network]/mapa/lib/station-times";
import type { NetworkConfig } from "@/app/lib/metro/types";

export type LiveDataStatus = "loading" | "live" | "empty" | "closed" | "stale" | "expired" | "unavailable";

export function liveDataStatus({ loading, error, isClosed, updatedAt, trainCount, network }: {
  loading: boolean;
  error: boolean;
  isClosed: boolean;
  updatedAt: Date | null;
  trainCount: number;
  network: NetworkConfig;
}): LiveDataStatus {
  if (error) {
    if (!updatedAt) {
      return "unavailable";
    }
    // Depois de falhas prolongadas, os comboios saem do mapa.
    return trainCount > 0 ? "stale" : "expired";
  }
  if (loading || !updatedAt) {
    return "loading";
  }
  if (isClosed) {
    return "closed";
  }
  if (trainCount > 0) {
    return "live";
  }

  const isOutsideSchedule = network.stations.every((station) => isMetroClosed(station, network, updatedAt));
  return isOutsideSchedule ? "closed" : "empty";
}

/** Texto da caixa de estado sobre o mapa. */
export function liveStatusMessage(status: LiveDataStatus, updatedAt: Date | null, visibleTrainCount: number): string {
  switch (status) {
    case "loading":
      return "A carregar comboios em tempo real…";
    case "unavailable":
      return "Não foi possível carregar os comboios em tempo real.";
    case "stale":
      return `Sem tempo real. Dados das ${formatUpdateTime(updatedAt)}, com posições estimadas.`;
    case "expired":
      return `Sem tempo real. Últimos dados das ${formatUpdateTime(updatedAt)}.`;
    case "empty":
      return "Sem comboios de momento.";
    case "closed":
      return "Metro encerrado.";
    case "live":
      return `${visibleTrainCount} comboios visíveis`;
  }
}

/** Aviso dos cartões do mapa quando os tempos não são os do momento. */
export function liveTimesNotice(status: LiveDataStatus, updatedAt: Date | null, times: StationTimes | null = null): string | null {
  if (status !== "stale" && status !== "expired" && status !== "unavailable") {
    return null;
  }

  // Passadas as previsões guardadas, os tempos da estação vêm do horário.
  const usesTimetable = status === "unavailable" || (times !== null && !hasLiveTimes(times));
  return usesTimetable
    ? "Sem tempo real. Tempos estimados pelo horário."
    : `Sem tempo real. Tempos calculados com os dados das ${formatUpdateTime(updatedAt)}.`;
}

function hasLiveTimes(times: StationTimes): boolean {
  return !times.isClosed && times.lines.some((line) => line.directions.some(({ source }) => source === "live"));
}

/** Texto do resumo sobre a última atualização. */
export function liveUpdateLabel(status: LiveDataStatus, updatedAt: Date | null): string {
  switch (status) {
    case "loading":
      return "A ligar ao tempo real";
    case "unavailable":
      return "Não foi possível atualizar";
    case "stale":
    case "expired":
      return `Dados das ${formatUpdateTime(updatedAt)}`;
    case "live":
    case "empty":
    case "closed":
      return `Atualizado às ${formatUpdateTime(updatedAt)}`;
  }
}

function formatUpdateTime(updatedAt: Date | null): string {
  return updatedAt?.toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" }) ?? "";
}
