export interface StationExit {
  /** Texto no catálogo de sinalética; número do nó no OpenStreetMap. */
  id: string | number;
  latitude: number;
  longitude: number;
  label: string;
  ref: string;
  wheelchair: string;
  elevator: boolean;
  source: "station-signage" | "openstreetmap";
}

export interface OverpassElement {
  id: number;
  lat: number;
  lon: number;
  tags?: Record<string, string>;
}
