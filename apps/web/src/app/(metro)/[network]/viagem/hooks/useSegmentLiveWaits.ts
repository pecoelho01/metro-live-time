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

const LIVE_REFRESH_INTERVAL_MS = 10_000;
const MAXIMUM_LIVE_WAITS_PER_SEGMENT = 3;

export function useSegmentLiveWaits(
  result: JourneyResult,
  network: NetworkConfig,
): Record<number, number[]> {
  const [liveWaits, setLiveWaits] = useState<Record<number, number[]>>({});

  useEffect(() => {
    const canUseLiveTimes = (
      !result.fullTransitOnly
      && network.dataMode === "live"
      && result.segments.length > 0
    );
    if (!canUseLiveTimes) {
      // Remove tempos da viagem anterior quando o novo percurso não suporta dados em direto.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setLiveWaits({});
      return;
    }

    const controller = new AbortController();

    async function refreshLiveTimes() {
      const waits = await loadSegmentWaits(result.segments, network, controller.signal);

      if (!controller.signal.aborted) {
        setLiveWaits(Object.fromEntries(waits.map((values, index) => [index, values])));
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
    return startStation ? getLiveWaits(segment, startStation, loadStationPayload(startStation.code), network) : [];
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
): Promise<number[]> {
  try {
    const payload = await payloadRequest;
    const startStationCode = startStation.code;
    const targetSide = directionSide(segment.line, startStationCode, segment.codes.at(-1) ?? "", network);

    function isLiveTrainInSegmentDirection(train: Departure) {
      const trainDestination = train.directionDestinationCode || train.destinationCode;
      return train.source === "live"
        && train.line === segment.line
        && directionSide(segment.line, startStationCode, trainDestination, network) === targetSide;
    }

    return createDepartureGroups(payload, startStation, network)
      .flatMap((group) => group.trains)
      .filter(isLiveTrainInSegmentDirection)
      .flatMap((train) => (train.seconds == null ? [] : [train.seconds]))
      .sort((left, right) => left - right)
      .slice(0, MAXIMUM_LIVE_WAITS_PER_SEGMENT);
  } catch {
    // Sem tempos em direto, a viagem continua a mostrar apenas a estimativa.
    return [];
  }
}
