"use client";

import { useEffect, useState } from "react";
import {
  createDepartureGroups,
  directionSide,
  type Departure,
} from "@/app/(metro)/[network]/lib/departures";
import { requestWaitingTimes } from "@/app/(metro)/[network]/lib/waiting-requests";
import type { JourneySegment } from "@/app/(metro)/[network]/viagem/lib/journey-planner";
import type { JourneyResult } from "@/app/(metro)/[network]/viagem/lib/types";
import type { NetworkConfig, Station } from "@/app/lib/metro/types";
import { isClosedWaitingPayload } from "@/app/lib/metro/waiting";

const LIVE_REFRESH_INTERVAL_MS = 10_000;
const MAXIMUM_LIVE_WAITS_PER_SEGMENT = 3;

interface SegmentLiveWaits {
  waitsBySegment: Record<number, number[]>;
  isClosed: boolean;
}

interface SegmentWaits {
  waits: number[];
  isClosed: boolean;
}

const NO_LIVE_WAITS: SegmentLiveWaits = { waitsBySegment: {}, isClosed: false };
const NO_SEGMENT_WAITS: SegmentWaits = { waits: [], isClosed: false };

export function useSegmentLiveWaits(
  result: JourneyResult,
  network: NetworkConfig,
): SegmentLiveWaits {
  const [liveWaits, setLiveWaits] = useState<SegmentLiveWaits>(NO_LIVE_WAITS);

  useEffect(() => {
    const canUseLiveTimes = (
      !result.fullTransitOnly
      && network.dataMode === "live"
      && result.segments.length > 0
    );
    if (!canUseLiveTimes) {
      // Remove tempos da viagem anterior quando o novo percurso não suporta dados em direto.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setLiveWaits(NO_LIVE_WAITS);
      return;
    }

    const controller = new AbortController();

    async function refreshLiveTimes() {
      const segmentWaits = await loadSegmentWaits(result.segments, network, controller.signal);

      if (!controller.signal.aborted) {
        setLiveWaits({
          waitsBySegment: Object.fromEntries(segmentWaits.map((segment, index) => [index, segment.waits])),
          isClosed: segmentWaits.some((segment) => segment.isClosed),
        });
      }
    }

    function refreshVisibleLiveTimes() {
      if (!document.hidden) void refreshLiveTimes();
    }

    void refreshLiveTimes();
    const timer = window.setInterval(refreshVisibleLiveTimes, LIVE_REFRESH_INTERVAL_MS);

    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [network, result]);

  return liveWaits;
}

function loadSegmentWaits(segments: JourneySegment[], network: NetworkConfig, signal: AbortSignal) {
  const startStations = segments.map((segment) => findStartStation(segment, network));
  const stationCodes = startStations.flatMap((station) => (station ? [station.code] : []));
  const loadStationPayload = requestWaitingTimes(stationCodes, signal);

  return Promise.all(segments.map((segment, index) => {
    const startStation = startStations[index];
    return startStation
      ? getLiveWaits(segment, startStation, loadStationPayload(startStation.code), network)
      : NO_SEGMENT_WAITS;
  }));
}

function findStartStation(segment: JourneySegment, network: NetworkConfig) {
  return network.stations.find((station) => station.code === segment.codes[0]);
}

async function getLiveWaits(
  segment: JourneySegment,
  startStation: Station,
  payloadRequest: Promise<unknown>,
  network: NetworkConfig,
): Promise<SegmentWaits> {
  try {
    const payload = await payloadRequest;
    const segmentEndCode = segment.codes.at(-1) ?? "";
    const segmentSide = directionSide(segment.line, startStation.code, segmentEndCode, network);

    function isLiveTrainReachingSegmentEnd(train: Departure) {
      if (train.source !== "live" || train.line !== segment.line) return false;

      // O destino real, e não o terminal da direção, porque o comboio pode terminar a meio da linha.
      // Um destino desconhecido não tem sentido na linha e é excluído: não há garantia de que lá chegue.
      const trainDestination = train.destinationCode;
      return trainDestination === segmentEndCode
        || directionSide(segment.line, segmentEndCode, trainDestination, network) === segmentSide;
    }

    const waits = createDepartureGroups(payload, startStation, network)
      .flatMap((group) => group.trains)
      .filter(isLiveTrainReachingSegmentEnd)
      .flatMap((train) => (train.seconds == null ? [] : [train.seconds]))
      .sort((left, right) => left - right)
      .slice(0, MAXIMUM_LIVE_WAITS_PER_SEGMENT);
    return { waits, isClosed: isClosedWaitingPayload(payload) };
  } catch {
    // Sem tempos em direto, a viagem continua a mostrar apenas a estimativa.
    return NO_SEGMENT_WAITS;
  }
}
