import type { OverpassResponse } from "@/server/features/station-exits/station-exits.types";
import { fetchJson, requestText, type TextResponse } from "@/server/http";

const OVERPASS_URL = "https://overpass-api.de/api/interpreter";
const APP_USER_AGENT = "MetroLiveTime/1.0 (https://github.com/pecoelho01/MetroLiveTime)";

export function fetchCatalogStationPage(stationCode: string): Promise<TextResponse> {
  return requestText(`https://perturbacoes.pt/stations/pt-ml-${stationCode}`, {
    headers: { accept: "text/html", "user-agent": APP_USER_AGENT },
  });
}

export function fetchSubwayEntrances(
  latitude: number,
  longitude: number,
): Promise<OverpassResponse> {
  const query = `[out:json];node(around:500,${latitude},${longitude})[railway=subway_entrance];out body;`;
  return fetchJson<OverpassResponse>(`${OVERPASS_URL}?data=${encodeURIComponent(query)}`, {
    headers: { accept: "application/json", "user-agent": APP_USER_AGENT },
  });
}
