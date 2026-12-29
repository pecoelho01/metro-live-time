// @vitest-environment jsdom

import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CONTEXT_RESTORE_TIMEOUT_MS,
  STYLE_TIMEOUT_MS,
  useMapLibre,
} from "@/app/(metro)/[network]/mapa/hooks/useMapLibre";

const library = vi.hoisted(() => ({
  failsToStart: false,
  emit: (() => undefined) as (event: string, data?: object) => void,
  removed: 0,
  areTracksLoaded: true,
}));

vi.mock("maplibre-gl", () => ({
  setWorkerUrl: () => undefined,
  Map: class {
    private listeners = new Map<string, (data: object) => void>();

    constructor() {
      if (library.failsToStart) throw new Error("Sem WebGL");
      library.emit = (event, data = {}) => this.listeners.get(event)?.(data);
    }

    getSource() {
      return {};
    }

    isSourceLoaded() {
      return library.areTracksLoaded;
    }

    setStyle() {}

    jumpTo() {}

    on(event: string, listener: (data: object) => void) {
      this.listeners.set(event, listener);
    }

    remove() {
      library.removed += 1;
    }
  },
}));

const onUnavailable = vi.fn();
const onStyleLoad = vi.fn();

function renderMap() {
  const container = { current: document.createElement("div") };
  return renderHook(() => useMapLibre(container, { getCamera: () => ({}), onStyleLoad, onUnavailable }));
}

async function emit(event: string, data?: object) {
  await act(async () => library.emit(event, data));
}

/** O estilo chega e, depois, o worker prepara as linhas. */
async function loadMap() {
  await emit("style.load");
  await emit("sourcedata");
}

beforeEach(() => {
  vi.useFakeTimers();
  library.failsToStart = false;
  library.removed = 0;
  library.areTracksLoaded = true;
});

afterEach(() => {
  cleanup();
  onUnavailable.mockClear();
  onStyleLoad.mockClear();
  vi.useRealTimers();
});

describe("escolha do mapa alternativo", () => {
  it("usa o diagrama quando o mapa não se consegue criar", () => {
    library.failsToStart = true;

    renderMap();

    expect(onUnavailable).toHaveBeenCalledTimes(1);
  });

  it("usa o diagrama quando o estilo falha", async () => {
    renderMap();

    await emit("error");

    expect(onUnavailable).toHaveBeenCalledTimes(1);
  });

  it("usa o diagrama quando o estilo não carrega a tempo", () => {
    renderMap();

    act(() => vi.advanceTimersByTime(STYLE_TIMEOUT_MS));

    expect(onUnavailable).toHaveBeenCalledTimes(1);
  });

  it("mantém o mapa depois de o estilo carregar, mesmo que falhe um mosaico", async () => {
    const view = renderMap();

    await loadMap();
    await emit("error");
    act(() => vi.advanceTimersByTime(STYLE_TIMEOUT_MS));

    expect(onStyleLoad).toHaveBeenCalledTimes(1);
    expect(view.result.current.map).not.toBeNull();
    expect(onUnavailable).not.toHaveBeenCalled();
  });

  it("usa o diagrama quando as linhas nunca ficam carregadas, mesmo com o estilo carregado", async () => {
    library.areTracksLoaded = false;
    const view = renderMap();

    await loadMap();
    expect(view.result.current.isStyleReady).toBe(false);
    act(() => vi.advanceTimersByTime(STYLE_TIMEOUT_MS));

    expect(onUnavailable).toHaveBeenCalledTimes(1);
  });

  it("usa o diagrama quando a fonte das linhas falha", async () => {
    library.areTracksLoaded = false;
    renderMap();
    await loadMap();

    await emit("error", { sourceId: "metro-tracks" });

    expect(onUnavailable).toHaveBeenCalledTimes(1);
  });

  it("ignora a falha de um mosaico do fornecedor enquanto as linhas carregam", async () => {
    library.areTracksLoaded = false;
    const view = renderMap();
    await loadMap();

    await emit("error", { sourceId: "openmaptiles" });
    await emit("error");
    expect(onUnavailable).not.toHaveBeenCalled();

    library.areTracksLoaded = true;
    await emit("sourcedata");
    expect(view.result.current.isStyleReady).toBe(true);
  });

  it("usa o diagrama quando não consegue acrescentar as camadas", async () => {
    onStyleLoad.mockImplementationOnce(() => {
      throw new Error("Camada inválida");
    });
    renderMap();

    await emit("style.load");

    expect(onUnavailable).toHaveBeenCalledTimes(1);
  });

  it("espera enquanto o separador está escondido", () => {
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
    renderMap();
    act(() => vi.advanceTimersByTime(STYLE_TIMEOUT_MS - 1));

    hidden.mockReturnValue(true);
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    act(() => vi.advanceTimersByTime(STYLE_TIMEOUT_MS));
    expect(onUnavailable).not.toHaveBeenCalled();

    // Ao voltar, o prazo recomeça inteiro.
    hidden.mockReturnValue(false);
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    act(() => vi.advanceTimersByTime(STYLE_TIMEOUT_MS - 1));
    expect(onUnavailable).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onUnavailable).toHaveBeenCalledTimes(1);
    hidden.mockRestore();
  });

  it("mantém o mapa pronto ao sair e voltar ao separador", async () => {
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
    renderMap();
    await loadMap();

    for (const isHidden of [true, false]) {
      hidden.mockReturnValue(isHidden);
      act(() => document.dispatchEvent(new Event("visibilitychange")));
    }
    act(() => vi.advanceTimersByTime(STYLE_TIMEOUT_MS));

    expect(onUnavailable).not.toHaveBeenCalled();
    hidden.mockRestore();
  });

  it("só conta o tempo de recuperação do WebGL com o separador à vista", async () => {
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    renderMap();
    await loadMap();

    await emit("webglcontextlost");
    act(() => vi.advanceTimersByTime(CONTEXT_RESTORE_TIMEOUT_MS));
    expect(onUnavailable).not.toHaveBeenCalled();

    hidden.mockReturnValue(false);
    act(() => document.dispatchEvent(new Event("visibilitychange")));
    act(() => vi.advanceTimersByTime(CONTEXT_RESTORE_TIMEOUT_MS));
    expect(onUnavailable).toHaveBeenCalledWith(true);
    hidden.mockRestore();
  });

  it("diz se vale a pena voltar a tentar: só quando o mapa já tinha funcionado", async () => {
    renderMap();
    await emit("error", {});
    expect(onUnavailable).toHaveBeenLastCalledWith(false);
    cleanup();

    renderMap();
    await loadMap();
    await act(async () => {
      document.documentElement.dataset.theme = "dark";
    });
    await emit("error", {});
    expect(onUnavailable).toHaveBeenLastCalledWith(true);
    delete document.documentElement.dataset.theme;
  });

  it("dá tempo à biblioteca para recuperar o contexto WebGL", async () => {
    renderMap();
    await loadMap();

    await emit("webglcontextlost");
    await emit("webglcontextrestored");
    act(() => vi.advanceTimersByTime(CONTEXT_RESTORE_TIMEOUT_MS));
    expect(onUnavailable).not.toHaveBeenCalled();

    await emit("webglcontextlost");
    act(() => vi.advanceTimersByTime(CONTEXT_RESTORE_TIMEOUT_MS));
    expect(onUnavailable).toHaveBeenCalledTimes(1);
  });

  it("remove o mapa ao sair da página", () => {
    const view = renderMap();

    view.unmount();

    expect(library.removed).toBe(1);
  });
});
