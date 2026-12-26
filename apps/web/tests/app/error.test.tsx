// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import GlobalError from "@/app/error";

const OFFLINE_HEADING = "Sem ligação à internet";
const GENERIC_HEADING = "Não foi possível abrir esta página";

function setOnline(isOnline: boolean) {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(isOnline);
}

function chunkLoadError() {
  const error = new Error("Failed to load chunk /_next/static/chunks/app.js");
  error.name = "ChunkLoadError";
  return error;
}

function renderError(error: Error) {
  const reset = vi.fn();
  const view = render(<GlobalError error={error} reset={reset} />);
  return { reset, ...view };
}

function retry() {
  fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
}

describe("página de erro", () => {
  const originalLocation = window.location;

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    Object.defineProperty(window, "location", { configurable: true, value: originalLocation });
  });

  it("sem ligação, avisa que falta um ficheiro e Tentar novamente recarrega a página", () => {
    const reload = vi.fn();
    Object.defineProperty(window, "location", { configurable: true, value: { reload } });
    setOnline(false);
    const { reset } = renderError(chunkLoadError());

    expect(screen.getByRole("heading", { name: OFFLINE_HEADING })).toBeDefined();
    expect(screen.getByText("Esta página ainda não está disponível sem ligação.")).toBeDefined();
    retry();

    expect(reload).toHaveBeenCalledOnce();
    expect(reset).not.toHaveBeenCalled();
  });

  it("mantém o texto quando a ligação volta com o ecrã aberto", () => {
    setOnline(false);
    const error = chunkLoadError();
    const { reset, rerender } = renderError(error);

    setOnline(true);
    rerender(<GlobalError error={error} reset={reset} />);

    expect(screen.getByRole("heading", { name: OFFLINE_HEADING })).toBeDefined();
  });

  it.each([
    { name: "um ficheiro em falta com ligação", isOnline: true, error: chunkLoadError() },
    { name: "outro erro sem ligação", isOnline: false, error: new Error("falha ao desenhar") },
  ])("com $name, mostra o erro genérico e chama reset", ({ isOnline, error }) => {
    setOnline(isOnline);
    const { reset } = renderError(error);

    expect(screen.getByRole("heading", { name: GENERIC_HEADING })).toBeDefined();
    expect(screen.queryByRole("heading", { name: OFFLINE_HEADING })).toBeNull();
    retry();

    expect(reset).toHaveBeenCalledOnce();
  });
});
