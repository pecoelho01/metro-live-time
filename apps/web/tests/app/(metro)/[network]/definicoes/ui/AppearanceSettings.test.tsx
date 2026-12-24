// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppearanceSettings } from "@/app/(metro)/[network]/definicoes/ui/AppearanceSettings";
import { createMemoryStorage } from "../../../../lib/memory-storage";

function themeOption(name: string) {
  return screen.getByRole<HTMLInputElement>("radio", { name });
}

function opacitySlider() {
  return screen.getByRole<HTMLInputElement>("slider", { name: "Opacidade do vidro" });
}

describe("cartão de aparência", () => {
  beforeEach(() => {
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    vi.stubGlobal("localStorage", createMemoryStorage());
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    document.documentElement.removeAttribute("style");
    document.documentElement.removeAttribute("data-theme");
  });

  it("oferece os três temas, com Sistema por omissão", () => {
    render(<AppearanceSettings />);

    const options = screen.getAllByRole<HTMLInputElement>("radio").map((option) => option.value);
    expect(options).toEqual(["system", "light", "dark"]);
    expect(themeOption("Sistema").checked).toBe(true);
    expect(opacitySlider().value).toBe("25");
  });

  it("guarda o tema escolhido e apaga-o ao voltar a Sistema", () => {
    render(<AppearanceSettings />);

    fireEvent.click(themeOption("Escuro"));
    expect(themeOption("Escuro").checked).toBe(true);
    expect(localStorage.getItem("metro-theme")).toBe("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");

    fireEvent.click(themeOption("Sistema"));
    expect(themeOption("Sistema").checked).toBe(true);
    expect(localStorage.getItem("metro-theme")).toBeNull();
    expect(document.documentElement.dataset.theme).toBe("light");
  });

  it("aplica e guarda a opacidade escolhida", () => {
    render(<AppearanceSettings />);

    fireEvent.change(opacitySlider(), { target: { value: "70" } });

    expect(opacitySlider().value).toBe("70");
    expect(opacitySlider().getAttribute("aria-valuetext")).toBe("70%");
    expect(localStorage.getItem("metro-glass-level")).toBe("70");
    expect(document.documentElement.style.getPropertyValue("--glass-level")).toBe("0.7");
  });
});
