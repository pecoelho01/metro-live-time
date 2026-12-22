// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMemoryStorage } from "./memory-storage";

type Appearance = typeof import("@/app/lib/appearance");

let appearance: Appearance;
let prefersDarkScheme = false;
let storage = createMemoryStorage();

function failStorage(method: "getItem" | "setItem" | "removeItem") {
  vi.spyOn(storage, method).mockImplementation(() => {
    throw new DOMException("Armazenamento bloqueado.", "SecurityError");
  });
}

describe("preferências de aparência", () => {
  beforeEach(async () => {
    prefersDarkScheme = false;
    storage = createMemoryStorage();
    vi.stubGlobal("localStorage", storage);
    vi.stubGlobal("matchMedia", () => ({ matches: prefersDarkScheme }));
    // O módulo guarda em memória o que o armazenamento recusa; cada teste começa sem isso.
    vi.resetModules();
    appearance = await import("@/app/lib/appearance");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.documentElement.removeAttribute("style");
    document.documentElement.removeAttribute("data-theme");
    document.documentElement.removeAttribute("data-unsaved-theme");
  });

  it("usa as omissões quando não há nada guardado", () => {
    expect(appearance.readThemePreference()).toBe("system");
    expect(appearance.readGlassLevel()).toBe(25);
  });

  it.each(["light", "dark"] as const)("lê o tema guardado (%s)", (theme) => {
    localStorage.setItem("metro-theme", theme);

    expect(appearance.readThemePreference()).toBe(theme);
  });

  it.each(["0", "40", "100"])("lê o nível de vidro guardado (%s)", (storedText) => {
    localStorage.setItem("metro-glass-level", storedText);

    expect(appearance.readGlassLevel()).toBe(Number(storedText));
  });

  it.each(["", " ", "-1", "101", "12.5", "NaN", "muito"])("ignora um nível inválido (%j)", (storedText) => {
    localStorage.setItem("metro-glass-level", storedText);

    expect(appearance.readGlassLevel()).toBe(25);
  });

  it("ignora um tema inválido", () => {
    localStorage.setItem("metro-theme", "azul");

    expect(appearance.readThemePreference()).toBe("system");
  });

  it("guarda e aplica as escolhas; Sistema apaga o tema guardado", () => {
    prefersDarkScheme = true;

    appearance.saveThemePreference("light");
    appearance.saveGlassLevel(60);
    expect(localStorage.getItem("metro-theme")).toBe("light");
    expect(localStorage.getItem("metro-glass-level")).toBe("60");
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.documentElement.style.getPropertyValue("--glass-level")).toBe("0.6");

    appearance.saveThemePreference("system");
    expect(localStorage.getItem("metro-theme")).toBeNull();
    expect(document.documentElement.dataset.theme).toBe("dark");
  });

  it("usa as omissões quando o armazenamento não deixa ler", () => {
    failStorage("getItem");

    expect(appearance.readThemePreference()).toBe("system");
    expect(appearance.readGlassLevel()).toBe(25);
  });

  it("aplica a escolha à página atual quando o armazenamento não a guarda", () => {
    failStorage("setItem");

    appearance.saveThemePreference("dark");
    appearance.saveGlassLevel(80);

    expect(appearance.readThemePreference()).toBe("dark");
    expect(appearance.readGlassLevel()).toBe(80);
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(document.documentElement.dataset.unsavedTheme).toBe("dark");
    expect(document.documentElement.style.getPropertyValue("--glass-level")).toBe("0.8");
  });

  it("reaplica o que outro separador guardou e avisa quem subscreve", () => {
    const listener = vi.fn();
    const unsubscribe = appearance.subscribeToAppearance(listener);
    localStorage.setItem("metro-theme", "dark");

    window.dispatchEvent(new StorageEvent("storage", { key: "metro-theme" }));

    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(listener).toHaveBeenCalledTimes(1);

    unsubscribe();
    window.dispatchEvent(new StorageEvent("storage", { key: "metro-theme" }));
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("reaplica a opacidade que outro separador guardou", () => {
    const unsubscribe = appearance.subscribeToAppearance(vi.fn());
    localStorage.setItem("metro-glass-level", "70");

    window.dispatchEvent(new StorageEvent("storage", { key: "metro-glass-level" }));

    expect(document.documentElement.style.getPropertyValue("--glass-level")).toBe("0.7");
    unsubscribe();
  });

  it("volta às omissões quando outro separador apaga o armazenamento", () => {
    const unsubscribe = appearance.subscribeToAppearance(vi.fn());
    failStorage("setItem");
    appearance.saveThemePreference("dark");
    appearance.saveGlassLevel(80);

    window.dispatchEvent(new StorageEvent("storage", { key: null }));

    expect(appearance.readThemePreference()).toBe("system");
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.documentElement.dataset.unsavedTheme).toBeUndefined();
    expect(document.documentElement.style.getPropertyValue("--glass-level")).toBe("0.25");
    unsubscribe();
  });

  it("deixa de marcar a escolha como não guardada quando o armazenamento volta a aceitar", () => {
    failStorage("setItem");
    appearance.saveThemePreference("dark");
    vi.restoreAllMocks();

    appearance.saveThemePreference("light");

    expect(document.documentElement.dataset.unsavedTheme).toBeUndefined();
    expect(localStorage.getItem("metro-theme")).toBe("light");
  });

  it("ignora alterações de outras chaves", () => {
    const listener = vi.fn();
    const unsubscribe = appearance.subscribeToAppearance(listener);

    window.dispatchEvent(new StorageEvent("storage", { key: "metro-favorite-groups-lisbon" }));

    expect(listener).not.toHaveBeenCalled();
    unsubscribe();
  });
});
