import type { ExpressionSpecification, LayerSpecification, Map as MapLibreMap, SymbolLayerSpecification } from "maplibre-gl";
import { lisbonTracks } from "@/app/(metro)/[network]/mapa/lib/map-network";

export const TRACKS_SOURCE = "metro-tracks";
export const TRAINS_SOURCE = "metro-trains";
export const TRACK_LAYERS = ["metro-track-casing", "metro-track"];
export const DIMMED_LINE_OPACITY = 0.15;

export type MapTheme = "light" | "dark";

const BASE_STYLE_URLS: Record<MapTheme, string> = {
  light: "https://tiles.openfreemap.org/styles/positron",
  dark: "https://tiles.openfreemap.org/styles/dark",
};
// Contorno das linhas e volume dos prédios: cores do fundo do mapa, que não têm token na app.
const CASING_COLORS: Record<MapTheme, string> = { light: "#ffffff", dark: "#000000" };
const BUILDING_COLORS: Record<MapTheme, string> = { light: "#e2ded6", dark: "#23282d" };
const BUILDING_SOURCE = "openmaptiles";
const BUILDINGS_MINIMUM_ZOOM = 14;
const DEFAULT_BUILDING_HEIGHT_METERS = 8;
const STREET_NAMES_MINIMUM_ZOOM = 14;
// Dos nomes de lugares, só ficam os concelhos: os bairros e "Lisboa" tapavam as estações.
const HIDDEN_PLACE_LABELS = /city|other|suburb|village/;
const HIDDEN_ROAD_SIGNS = /shield|oneway/;
const INTERCHANGE_LABELS_MINIMUM_ZOOM = 12;
const ALL_LABELS_MINIMUM_ZOOM = 14;

export function mapStyleUrl(theme: MapTheme): string {
  return BASE_STYLE_URLS[theme];
}

export function documentTheme(): MapTheme {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

export function mapStationLabelLevel(zoom: number) {
  if (zoom >= ALL_LABELS_MINIMUM_ZOOM) {
    return "all";
  }
  return zoom >= INTERCHANGE_LABELS_MINIMUM_ZOOM ? "interchanges" : "none";
}

/** Cor da linha a partir do token da app (`--blue`, `--yellow`, ...), para o mapa não as repetir. */
export function lineColor(lineClass: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(`--${lineClass}`).trim();
}

/** Ajusta o estilo base e acrescenta as camadas da app. Pode ser chamada mais do que uma vez. */
export function addMetroLayers(map: MapLibreMap, lineClasses: Record<string, string>) {
  if (map.getSource(TRACKS_SOURCE)) {
    return;
  }

  adjustBaseLayers(map);
  addBuildings(map);
  addTracks(map, lineClasses);
  map.addSource(TRAINS_SOURCE, { type: "geojson", data: { type: "FeatureCollection", features: [] } });
  map.addLayer({
    id: TRAINS_SOURCE,
    type: "fill-extrusion",
    source: TRAINS_SOURCE,
    paint: {
      "fill-extrusion-color": ["get", "color"],
      "fill-extrusion-height": ["get", "height"],
      "fill-extrusion-base": 1,
    },
  });
}

function adjustBaseLayers(map: MapLibreMap) {
  for (const layer of map.getStyle().layers) {
    if ("source-layer" in layer && layer["source-layer"] === "building") {
      map.setLayoutProperty(layer.id, "visibility", "none");
    }
    if (layer.type === "symbol") {
      simplifyLabels(map, layer);
    }
    if (layer.type === "symbol" && JSON.stringify(layer.layout?.["text-field"] ?? "").includes("name_en")) {
      map.setLayoutProperty(layer.id, "text-field", ["get", "name"]);
    }
  }
}

/** Tira do mapa base os textos que competem com os nomes das estações. */
function simplifyLabels(map: MapLibreMap, layer: SymbolLayerSpecification) {
  const sourceLayer = layer["source-layer"];
  const isClutter = sourceLayer === "aerodrome_label"
    || (sourceLayer === "place" && HIDDEN_PLACE_LABELS.test(layer.id))
    || HIDDEN_ROAD_SIGNS.test(layer.id);

  if (isClutter) {
    map.setLayoutProperty(layer.id, "visibility", "none");
  } else if (sourceLayer === "transportation_name") {
    map.setLayerZoomRange(layer.id, Math.max(layer.minzoom ?? 0, STREET_NAMES_MINIMUM_ZOOM), layer.maxzoom ?? 24);
  }
}

function addBuildings(map: MapLibreMap) {
  if (!map.getSource(BUILDING_SOURCE)) {
    return;
  }

  const height: ExpressionSpecification = ["coalesce", ["get", "render_height"], DEFAULT_BUILDING_HEIGHT_METERS];
  const buildings: LayerSpecification = {
    id: "metro-buildings",
    type: "fill-extrusion",
    source: BUILDING_SOURCE,
    "source-layer": "building",
    minzoom: BUILDINGS_MINIMUM_ZOOM,
    paint: {
      "fill-extrusion-color": BUILDING_COLORS[documentTheme()],
      "fill-extrusion-height": height,
      "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
      "fill-extrusion-opacity": 0.85,
    },
  };
  const firstLabel = map.getStyle().layers.find((layer) => layer.type === "symbol");
  map.addLayer(buildings, firstLabel?.id);
}

function addTracks(map: MapLibreMap, lineClasses: Record<string, string>) {
  map.addSource(TRACKS_SOURCE, {
    type: "geojson",
    data: {
      type: "FeatureCollection",
      features: Object.entries(lisbonTracks).map(([line, track]) => ({
        type: "Feature",
        geometry: { type: "LineString", coordinates: track.points },
        properties: { line, color: lineColor(lineClasses[line]) },
      })),
    },
  });

  const [casingLayer, trackLayer] = TRACK_LAYERS;
  const layout = { "line-cap": "round", "line-join": "round" } as const;
  map.addLayer({
    id: casingLayer,
    type: "line",
    source: TRACKS_SOURCE,
    layout,
    paint: { "line-color": CASING_COLORS[documentTheme()], "line-width": zoomWidth(4, 10, 40) },
  });
  map.addLayer({
    id: trackLayer,
    type: "line",
    source: TRACKS_SOURCE,
    layout,
    paint: { "line-color": ["get", "color"], "line-width": zoomWidth(2.5, 6, 28) },
  });
}

function zoomWidth(atZoom10: number, atZoom14: number, atZoom18: number): ExpressionSpecification {
  return ["interpolate", ["exponential", 1.6], ["zoom"], 10, atZoom10, 14, atZoom14, 18, atZoom18];
}
