import { isRecord } from "@/app/lib/records";
import { decodeHtml, normalizeText } from "@/app/lib/text";
import type {
  OverpassElement,
  StationExit,
} from "@/server/features/station-exits/station-exits.types";
import { asRecord, createHttpError } from "@/server/http";

export function parseCatalogStationExits(html: string, stationCode: string): StationExit[] {
  const exitLists = [...html.matchAll(/<ul class="exit-list">([\s\S]*?)<\/ul>/gi)];
  return exitLists.flatMap((list) => {
    return [...list[1].matchAll(
      /<li class="([^"]*)">[\s\S]*?query=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)"[^>]*>([\s\S]*?)<\/a>/gi,
    )].map((match, index): StationExit => ({
      id: `${stationCode}-${index}-${match[2]}-${match[3]}`,
      latitude: Number(match[2]),
      longitude: Number(match[3]),
      label: decodeHtml(match[4]),
      ref: "",
      wheelchair: /\blift\b/i.test(match[1]) ? "yes" : "",
      elevator: /\blift\b/i.test(match[1]),
      source: "station-signage",
    }));
  }).filter((exit) => exit.label && Number.isFinite(exit.latitude) && Number.isFinite(exit.longitude));
}

export function mapOpenStreetMapExits(response: unknown, stationName: string): StationExit[] {
  const elements = asRecord(response)?.elements;
  if (!Array.isArray(elements)) {
    const message = "O OpenStreetMap devolveu uma resposta inválida.";
    throw createHttpError(message, 502, { error: "invalid_upstream_response", message });
  }
  const stationKey = normalizeText(stationName);

  // Um elemento inválido é ignorado para não esconder as restantes saídas.
  return elements
    .filter(isOverpassElement)
    .filter((entrance) => normalizeText(entrance.tags?.name) === stationKey)
    .map((entrance): StationExit => ({
      id: entrance.id,
      latitude: entrance.lat,
      longitude: entrance.lon,
      ref: entrance.tags?.ref || "",
      wheelchair: entrance.tags?.wheelchair || "",
      elevator: entrance.tags?.highway === "elevator",
      label: "",
      source: "openstreetmap",
    }));
}

function isOverpassElement(value: unknown): value is OverpassElement {
  return isRecord(value)
    && typeof value.id === "number"
    && Number.isFinite(value.lat)
    && Number.isFinite(value.lon)
    && (value.tags === undefined || isRecord(value.tags));
}
