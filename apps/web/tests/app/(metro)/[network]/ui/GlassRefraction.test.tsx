// @vitest-environment jsdom

import { cleanup, render } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GlassRefraction } from "@/app/(metro)/[network]/ui/GlassRefraction";

const disconnect = vi.fn();

class ResizeObserverMock {
  constructor(private readonly notify: () => void) {}

  observe() {
    this.notify();
  }

  disconnect = disconnect;
}

function useBrowserBrands(brands: string[]) {
  Object.defineProperty(navigator, "userAgentData", {
    configurable: true,
    value: { brands: brands.map((brand) => ({ brand })) },
  });
}

function createBar(width: number, height: number) {
  const bar = document.createElement("nav");
  bar.style.borderTopLeftRadius = "999px";
  Object.defineProperty(bar, "offsetWidth", { value: width });
  Object.defineProperty(bar, "offsetHeight", { value: height });
  document.body.append(bar);
  return bar;
}

describe("refração do vidro", () => {
  beforeEach(() => vi.stubGlobal("ResizeObserver", ResizeObserverMock));

  afterEach(() => {
    cleanup();
    Reflect.deleteProperty(navigator, "userAgentData");
    document.body.replaceChildren();
    vi.unstubAllGlobals();
    disconnect.mockClear();
  });

  it("não renderiza nada no servidor", () => {
    useBrowserBrands(["Chromium"]);

    expect(renderToStaticMarkup(<GlassRefraction />)).toBe("");
  });

  it("não muda nada em browsers sem userAgentData", () => {
    const bar = createBar(370, 64);

    render(<GlassRefraction />, { container: bar });

    expect(bar.innerHTML).toBe("");
    expect(bar.dataset.refraction).toBeUndefined();
  });

  it("em Chromium cria o filtro à medida do pai e marca-o", () => {
    useBrowserBrands(["Not A Brand", "Chromium"]);
    const bar = createBar(370, 64);

    render(<GlassRefraction />, { container: bar });

    const filter = bar.querySelector("filter#glass-refraction");
    expect(filter?.getAttribute("width")).toBe("370");
    expect(filter?.getAttribute("height")).toBe("64");
    expect(bar.dataset.refraction).toBe("on");
    // Raio limitado a metade da altura (32) menos a banda de 12 px.
    const map = decodeURIComponent(bar.querySelector("feImage")?.getAttribute("href") ?? "");
    expect(map).toContain('rx="20"');
  });

  it("não marca um pai sem tamanho", () => {
    useBrowserBrands(["Chromium"]);
    const bar = createBar(0, 0);

    render(<GlassRefraction />, { container: bar });

    expect(bar.querySelector("filter")).toBeNull();
    expect(bar.dataset.refraction).toBeUndefined();
  });

  it("limpa a marca e o observador ao sair", () => {
    useBrowserBrands(["Chromium"]);
    const bar = createBar(370, 64);
    const { unmount } = render(<GlassRefraction />, { container: bar });

    unmount();

    expect(bar.dataset.refraction).toBeUndefined();
    expect(disconnect).toHaveBeenCalled();
  });
});
