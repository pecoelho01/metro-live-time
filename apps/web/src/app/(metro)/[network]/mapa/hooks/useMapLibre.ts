"use client";

import { Map as MapLibreMap, setWorkerUrl, type JumpToOptions, type MapOptions } from "maplibre-gl";
import { useEffect, useRef, useState, type RefObject } from "react";
import { documentTheme, mapStyleUrl, TRACKS_SOURCE } from "@/app/(metro)/[network]/mapa/lib/map-style";

/** Sem o estilo base e as linhas ao fim deste tempo, o mapa 3D dá lugar ao diagrama. */
export const STYLE_TIMEOUT_MS = 10_000;
/** Tempo dado à biblioteca para recuperar um contexto WebGL perdido. */
export const CONTEXT_RESTORE_TIMEOUT_MS = 5_000;

// O worker do MapLibre é servido pela própria app: o caminho que a biblioteca deduz não existe no build.
setWorkerUrl(new URL("maplibre-gl/dist/maplibre-gl-worker.mjs", import.meta.url).href);

interface MapLibreOptions {
  /** Calculada ao criar o mapa, já com os controlos no ecrã. */
  getCamera: (container: HTMLElement) => Omit<MapOptions, "container" | "style"> & JumpToOptions;
  onStyleLoad: (map: MapLibreMap) => void;
  /** `canRecover`: o mapa já tinha funcionado, por isso vale a pena voltar a tentar mais tarde. */
  onUnavailable: (canRecover: boolean) => void;
}

export function useMapLibre(containerRef: RefObject<HTMLDivElement | null>, options: MapLibreOptions) {
  const [map, setMap] = useState<MapLibreMap | null>(null);
  // Disponível logo ao criar: a câmara tem de reagir a gestos e rotações ainda durante o carregamento.
  const [cameraMap, setCameraMap] = useState<MapLibreMap | null>(null);
  // Muda sempre que o estilo base é (re)carregado e as camadas da app voltam a estar vazias.
  const [styleRevision, setStyleRevision] = useState(0);
  const [isStyleReady, setIsStyleReady] = useState(false);
  const isContextLostRef = useRef(false);
  // O mapa é criado uma só vez, com as opções do primeiro render.
  const optionsRef = useRef(options);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) {
      return;
    }

    const { getCamera, onStyleLoad, onUnavailable } = optionsRef.current;
    let theme = documentTheme();
    let createdMap: MapLibreMap;
    try {
      const camera = getCamera(container);
      createdMap = new MapLibreMap({ ...camera, container, style: mapStyleUrl(theme), attributionControl: false });
      // O construtor ignora as margens da câmara.
      createdMap.jumpTo(camera);
    } catch {
      // Sem WebGL, o construtor falha e o diagrama substitui o mapa.
      onUnavailable(false);
      return;
    }

    // Pronto só com as linhas desenháveis: o estilo carrega mesmo que o worker que as prepara falhe.
    let hasLayers = false;
    let isReady = false;
    let hasBeenReady = false;
    let styleTimer = 0;
    let contextTimer = 0;

    function giveUp() {
      onUnavailable(hasBeenReady);
    }

    function waitForStyle() {
      hasLayers = false;
      isReady = false;
      setIsStyleReady(false);
      restartStyleTimer();
    }

    /** Num separador escondido o mapa não é desenhado, por isso o prazo só conta com a página à vista. */
    function restartStyleTimer() {
      window.clearTimeout(styleTimer);
      if (!isReady && !document.hidden) {
        styleTimer = window.setTimeout(giveUp, STYLE_TIMEOUT_MS);
      }
    }

    function restartContextTimer() {
      window.clearTimeout(contextTimer);
      if (isContextLostRef.current && !document.hidden) {
        contextTimer = window.setTimeout(giveUp, CONTEXT_RESTORE_TIMEOUT_MS);
      }
    }

    function handleVisibilityChange() {
      restartStyleTimer();
      restartContextTimer();
    }

    setCameraMap(createdMap);
    waitForStyle();
    document.addEventListener("visibilitychange", handleVisibilityChange);
    createdMap.on("error", (event) => {
      // Falhas de mosaicos e fontes do fornecedor não justificam trocar de mapa; das linhas, sim.
      const sourceId = "sourceId" in event ? event.sourceId : undefined;
      if (!isReady && (sourceId === TRACKS_SOURCE || (!hasLayers && sourceId === undefined))) {
        giveUp();
      }
    });
    createdMap.on("style.load", () => {
      try {
        onStyleLoad(createdMap);
        hasLayers = true;
      } catch {
        giveUp();
      }
    });
    createdMap.on("sourcedata", () => {
      if (isReady || !hasLayers || !createdMap.getSource(TRACKS_SOURCE) || !createdMap.isSourceLoaded(TRACKS_SOURCE)) {
        return;
      }
      isReady = true;
      hasBeenReady = true;
      window.clearTimeout(styleTimer);
      setMap(createdMap);
      setIsStyleReady(true);
      setStyleRevision((revision) => revision + 1);
    });
    createdMap.on("webglcontextlost", () => {
      isContextLostRef.current = true;
      restartContextTimer();
    });
    createdMap.on("webglcontextrestored", () => {
      isContextLostRef.current = false;
      window.clearTimeout(contextTimer);
    });

    const themeObserver = new MutationObserver(() => {
      if (documentTheme() === theme) {
        return;
      }
      theme = documentTheme();
      waitForStyle();
      createdMap.setStyle(mapStyleUrl(theme), { diff: false });
    });
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

    return () => {
      themeObserver.disconnect();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.clearTimeout(styleTimer);
      window.clearTimeout(contextTimer);
      createdMap.remove();
      setMap(null);
      setCameraMap(null);
    };
  }, [containerRef]);

  return { map, cameraMap, styleRevision, isStyleReady, isContextLostRef };
}
