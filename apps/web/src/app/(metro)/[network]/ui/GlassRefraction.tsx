"use client";

import { type RefObject, useEffect, useRef, useState, useSyncExternalStore } from "react";

const FILTER_ID = "glass-refraction";
/** Largura da banda junto ao contorno onde o fundo é distorcido. */
const EDGE_BAND_PX = 12;
/** Negativo: cada ponto da borda vai buscar o fundo mais para dentro, como numa lente. */
const DISPLACEMENT_SCALE = -44;
/** Cor neutra do mapa de deslocação (vermelho e verde a meio): o interior não se desloca. */
const NEUTRAL_DISPLACEMENT_COLOR = "#808000";

type ElementShape = { width: number; height: number; radius: number };

type BrowserWithBrands = Navigator & { userAgentData?: { brands?: { brand: string }[] } };

/**
 * O Safari aceita `url()` em `CSS.supports` mas não desenha o filtro, por isso a deteção é pelo browser.
 * Só o Chromium expõe `navigator.userAgentData`.
 */
function isChromium() {
  const browser: BrowserWithBrands = navigator;
  return browser.userAgentData?.brands?.some(({ brand }) => brand === "Chromium") ?? false;
}

function subscribeToNothing() {
  return () => {};
}

function isChromiumOnServer() {
  return false;
}

function measureShape(element: HTMLElement): ElementShape {
  const width = element.offsetWidth;
  const height = element.offsetHeight;
  const declaredRadius = Number.parseFloat(getComputedStyle(element).borderTopLeftRadius) || 0;

  return { width, height, radius: Math.min(declaredRadius, width / 2, height / 2) };
}

/**
 * Mapa de deslocação do tamanho do elemento: o vermelho desloca na horizontal e o verde na vertical.
 * O retângulo interior neutro, desfocado, limita a distorção a uma banda junto ao contorno.
 */
function displacementMapUrl({ width, height, radius }: ElementShape) {
  const innerWidth = Math.max(width - 2 * EDGE_BAND_PX, 0);
  const innerHeight = Math.max(height - 2 * EDGE_BAND_PX, 0);
  const innerRadius = Math.max(radius - EDGE_BAND_PX, 0);
  const map = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">`,
    `<defs><linearGradient id="x"><stop stop-color="#000"/><stop offset="1" stop-color="#f00"/></linearGradient>`,
    `<linearGradient id="y" x2="0" y2="1"><stop stop-color="#000"/><stop offset="1" stop-color="#0f0"/></linearGradient>`,
    `<filter id="soften"><feGaussianBlur stdDeviation="${EDGE_BAND_PX / 2}"/></filter></defs>`,
    `<rect width="100%" height="100%" fill="url(#x)"/>`,
    `<rect width="100%" height="100%" fill="url(#y)" style="mix-blend-mode:screen"/>`,
    `<rect x="${EDGE_BAND_PX}" y="${EDGE_BAND_PX}" width="${innerWidth}" height="${innerHeight}"`,
    ` rx="${innerRadius}" fill="${NEUTRAL_DISPLACEMENT_COLOR}" filter="url(#soften)"/></svg>`,
  ].join("");

  return `data:image/svg+xml,${encodeURIComponent(map)}`;
}

/** Acompanha o tamanho e o raio do elemento que contém o SVG do filtro. */
function useParentShape(childRef: RefObject<SVGSVGElement | null>, isEnabled: boolean) {
  const [shape, setShape] = useState<ElementShape | null>(null);

  useEffect(() => {
    const parent = childRef.current?.parentElement;
    if (!isEnabled || !parent) return;

    const observer = new ResizeObserver(() => setShape(measureShape(parent)));
    observer.observe(parent, { box: "border-box" });
    return () => observer.disconnect();
  }, [childRef, isEnabled]);

  return shape;
}

function RefractionFilter({ shape }: { shape: ElementShape }) {
  const { width, height } = shape;

  return (
    <filter
      id={FILTER_ID}
      filterUnits="userSpaceOnUse"
      x="0"
      y="0"
      width={width}
      height={height}
      colorInterpolationFilters="sRGB"
    >
      <feImage href={displacementMapUrl(shape)} x="0" y="0" width={width} height={height} result="map" />
      <feDisplacementMap
        in="SourceGraphic"
        in2="map"
        scale={DISPLACEMENT_SCALE}
        xChannelSelector="R"
        yChannelSelector="G"
        result="displaced"
      />
      {/* O original por baixo evita que o texto nítido do fundo apareça nas bordas. */}
      <feMerge>
        <feMergeNode in="SourceGraphic" />
        <feMergeNode in="displaced" />
      </feMerge>
    </filter>
  );
}

/**
 * Filtro SVG de refração para o elemento pai, usado pelo CSS em `[data-refraction="on"]`.
 * Fora do Chromium não renderiza nada e o pai fica com o desfoque normal.
 */
export function GlassRefraction() {
  const isSupported = useSyncExternalStore(subscribeToNothing, isChromium, isChromiumOnServer);
  const svgRef = useRef<SVGSVGElement>(null);
  const shape = useParentShape(svgRef, isSupported);
  const isReady = Boolean(shape && shape.width > 0 && shape.height > 0);

  useEffect(() => {
    const parent = svgRef.current?.parentElement;
    if (!isReady || !parent) return;

    parent.setAttribute("data-refraction", "on");
    return () => {
      parent.removeAttribute("data-refraction");
    };
  }, [isReady]);

  if (!isSupported) return null;

  return (
    <svg ref={svgRef} className="glass-refraction" aria-hidden="true" focusable="false" width="0" height="0">
      {shape && isReady ? <RefractionFilter shape={shape} /> : null}
    </svg>
  );
}
