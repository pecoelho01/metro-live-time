// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AssistantGuide } from "@/app/(metro)/[network]/viagem/ui/AssistantGuide";
import { getNetworkById } from "@/app/lib/metro/config";

const MCP_SERVER_URL = "https://metro-live-time.vercel.app/mcp";
const COPY_FAILURE = "Não foi possível copiar. Seleciona o endereço e copia-o.";

function renderGuide(networkId: "lisbon" | "porto" = "lisbon") {
  return render(<AssistantGuide network={getNetworkById(networkId)} />);
}

function stubClipboard(clipboard: Pick<Clipboard, "writeText"> | undefined) {
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: clipboard });
}

async function clickCopy() {
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Copiar" })));
}

function selectedSteps() {
  return screen.getByRole("tabpanel").textContent;
}

describe("AssistantGuide", () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    Reflect.deleteProperty(navigator, "clipboard");
  });

  it("mostra em Lisboa o endereço, as perguntas e os tempos reais", () => {
    renderGuide("lisbon");

    expect(screen.getByRole("heading", { name: "Planeia a viagem com a tua IA" })).toBeTruthy();
    expect(screen.getByText(MCP_SERVER_URL)).toBeTruthy();
    expect(screen.getByText("Estou no Rato e quero ir ao Oceanário. Como vou?")).toBeTruthy();
    expect(screen.getByText("Como está a linha Verde?")).toBeTruthy();
    expect(screen.getByText("Os tempos são reais, ou estimados quando o Metro não os disponibiliza.")).toBeTruthy();
  });

  it("mostra no Porto perguntas próprias, sem estado das linhas, e tempos sempre estimados", () => {
    renderGuide("porto");

    expect(screen.getByText("Estou na Trindade e quero ir ao Estádio do Dragão. Como vou?")).toBeTruthy();
    expect(screen.getByText("Quando passa o próximo metro na Casa da Música?")).toBeTruthy();
    expect(screen.getByText("Os tempos são sempre estimados.")).toBeTruthy();
    expect(screen.queryByText(/Como está a linha/)).toBeNull();
    expect(screen.queryByText(/Os tempos são reais/)).toBeNull();
  });

  describe("separadores", () => {
    beforeEach(() => {
      renderGuide();
    });

    it("começa no ChatGPT e muda para o Claude com um clique", () => {
      expect(selectedSteps()).toContain("Add custom MCP server");

      fireEvent.click(screen.getByRole("tab", { name: "Claude" }));

      expect(selectedSteps()).toContain("Add custom connector");
      expect(screen.getByRole("tab", { name: "Claude" }).getAttribute("aria-selected")).toBe("true");
    });

    it("muda com as setas, dando a volta, e leva o foco", () => {
      const chatGptTab = screen.getByRole("tab", { name: "ChatGPT" });
      const claudeTab = screen.getByRole("tab", { name: "Claude" });

      fireEvent.keyDown(chatGptTab, { key: "ArrowLeft" });
      expect(document.activeElement).toBe(claudeTab);
      expect(claudeTab.tabIndex).toBe(0);
      expect(chatGptTab.tabIndex).toBe(-1);

      fireEvent.keyDown(claudeTab, { key: "ArrowRight" });
      expect(document.activeElement).toBe(chatGptTab);
    });

    it("ignora as setas com modificadores", () => {
      fireEvent.keyDown(screen.getByRole("tab", { name: "ChatGPT" }), { key: "ArrowRight", altKey: true });

      expect(selectedSteps()).toContain("Add custom MCP server");
    });

    it("abre as definições dos assistentes numa nova janela", () => {
      const link = screen.getByRole("link", { name: "chatgpt.com/plugins" });

      expect(link.getAttribute("href")).toBe("https://chatgpt.com/plugins");
      expect(link.getAttribute("target")).toBe("_blank");
      expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    });
  });

  describe("copiar o endereço", () => {
    it("confirma a cópia e volta a Copiar ao fim de 2 segundos", async () => {
      vi.useFakeTimers();
      const writeText = vi.fn().mockResolvedValue(undefined);
      stubClipboard({ writeText });
      renderGuide();

      await clickCopy();

      expect(writeText).toHaveBeenCalledExactlyOnceWith(MCP_SERVER_URL);
      expect(screen.getByRole("status").textContent).toBe("Endereço copiado");
      act(() => vi.advanceTimersByTime(1999));
      expect(screen.getByRole("button", { name: "Copiado" })).toBeTruthy();

      act(() => vi.advanceTimersByTime(1));
      expect(screen.getByRole("button", { name: "Copiar" })).toBeTruthy();
      expect(screen.getByRole("status").textContent).toBe("");
    });

    it.each([
      ["a cópia falha", { writeText: vi.fn().mockRejectedValue(new Error("recusado")) }],
      ["o browser não tem clipboard", undefined],
    ])("avisa, sem afirmar que copiou, quando %s", async (_, clipboard) => {
      stubClipboard(clipboard);
      renderGuide();

      await clickCopy();

      expect(screen.getByRole("status").textContent).toBe(COPY_FAILURE);
      expect(screen.queryByRole("button", { name: "Copiado" })).toBeNull();
    });

    it("limpa o temporizador ao sair da página", async () => {
      vi.useFakeTimers();
      stubClipboard({ writeText: vi.fn().mockResolvedValue(undefined) });
      const { unmount } = renderGuide();
      await clickCopy();
      expect(vi.getTimerCount()).toBe(1);

      unmount();

      expect(vi.getTimerCount()).toBe(0);
    });
  });
});
