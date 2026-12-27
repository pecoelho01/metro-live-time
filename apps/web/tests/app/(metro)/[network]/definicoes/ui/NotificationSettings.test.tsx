// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NotificationSettings } from "@/app/(metro)/[network]/definicoes/ui/NotificationSettings";
import { useWebPush } from "@/app/(metro)/[network]/ui/WebPushProvider";
import { getNetworkBySlug } from "@/app/lib/metro/config";

vi.mock("@/app/(metro)/[network]/ui/WebPushProvider", () => ({ useWebPush: vi.fn() }));

const useWebPushMock = vi.mocked(useWebPush);
const network = getNetworkBySlug("lisboa");
if (!network) throw new Error("A configuração de Lisboa não existe.");

describe("Definições de notificações Web Push", () => {
  afterEach(() => cleanup());

  beforeEach(() => {
    useWebPushMock.mockReturnValue(webPushState());
  });

  it("não inicia a ativação ao carregar a página", () => {
    const setEnabled = vi.fn();
    useWebPushMock.mockReturnValue(webPushState({ setEnabled }));
    render(<NotificationSettings network={network} />);

    expect(screen.getByText("Ainda não pedida")).toBeTruthy();
    expect(setEnabled).not.toHaveBeenCalled();
  });

  it("ativa apenas depois de um gesto explícito", () => {
    const setEnabled = vi.fn();
    useWebPushMock.mockReturnValue(webPushState({ setEnabled }));
    render(<NotificationSettings network={network} />);

    fireEvent.click(screen.getByRole("switch", { name: "Desativadas" }));
    expect(setEnabled).toHaveBeenCalledExactlyOnceWith(true);
  });

  it("apresenta a permissão bloqueada e instruções úteis", () => {
    useWebPushMock.mockReturnValue(webPushState({ permission: "denied" }));
    render(<NotificationSettings network={network} />);

    expect(screen.getByText("Bloqueada")).toBeTruthy();
    expect(screen.getByText(/Abre as definições do site/)).toBeTruthy();
  });

  it("apresenta instruções específicas para instalar no iPhone ou iPad", () => {
    useWebPushMock.mockReturnValue(webPushState({
      available: false,
      permission: "unsupported",
      requiresHomeScreenInstallation: true,
    }));
    render(<NotificationSettings network={network} />);

    expect(screen.getByText(/adiciona primeiro o MetroLiveTime ao ecrã principal/)).toBeTruthy();
  });

  it("sincroniza a linha selecionada pelo controlo acessível", () => {
    const toggleLine = vi.fn();
    useWebPushMock.mockReturnValue(webPushState({
      enabled: true,
      selectedLines: ["Azul"],
      isLineSelected: (line: string) => line === "Azul",
      toggleLine,
    }));
    render(<NotificationSettings network={network} />);

    const lineButton = screen.getByRole("button", { name: /Linha Azul/ });
    expect(lineButton.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(lineButton);
    expect(toggleLine).toHaveBeenCalledExactlyOnceWith("Azul");
  });
});

function webPushState(changes: Record<string, unknown> = {}) {
  return {
    available: true,
    busy: false,
    dismissLoss: vi.fn(),
    enabled: false,
    error: "",
    hasPendingLoss: false,
    hasPreferences: false,
    isLineSelected: () => false,
    permission: "default" as const,
    removeSubscription: vi.fn(),
    requiresHomeScreenInstallation: false,
    selectedLines: [],
    setEnabled: vi.fn(),
    toggleLine: vi.fn(),
    ...changes,
  };
}
