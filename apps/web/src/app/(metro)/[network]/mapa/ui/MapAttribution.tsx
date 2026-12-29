"use client";

import type { Map as MapLibreMap } from "maplibre-gl";
import { useEffect, useState } from "react";

/** Créditos obrigatórios do mapa. Num ecrã pequeno, recolhem para um botão ao primeiro toque no mapa. */
export function MapAttribution({ map }: { map: MapLibreMap | null }) {
  const [isOpen, setIsOpen] = useState(true);

  useEffect(() => {
    // Os marcadores estão dentro do contentor, por isso tocar num comboio ou numa estação também conta.
    const container = map?.getContainer();
    function collapse() {
      setIsOpen(false);
    }
    container?.addEventListener("pointerdown", collapse);
    return () => container?.removeEventListener("pointerdown", collapse);
  }, [map]);

  return (
    <div className={`network-map__attribution network-map__attribution--3d${isOpen ? " is-open" : ""}`}>
      <button type="button" aria-label="Créditos do mapa" aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)}>
        <span aria-hidden="true">i</span>
      </button>
      <p>
        <a href="https://openfreemap.org" target="_blank" rel="noreferrer">OpenFreeMap</a>{" "}
        <a href="https://openmaptiles.org" target="_blank" rel="noreferrer">© OpenMapTiles</a>{" "}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a>
      </p>
    </div>
  );
}
