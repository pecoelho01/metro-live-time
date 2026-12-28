// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LineNotificationButton } from "@/app/(metro)/[network]/linhas/ui/LineNotificationButton";
import { useWebPush } from "@/app/(metro)/[network]/ui/WebPushProvider";

vi.mock("@/app/(metro)/[network]/ui/WebPushProvider", () => ({ useWebPush: vi.fn() }));

const useWebPushMock = vi.mocked(useWebPush);

describe("sino de notificações de uma linha", () => {
  afterEach(() => cleanup());

  it("fica desativado quando o controlo global está desligado", () => {
    useWebPushMock.mockReturnValue(webPushState({ enabled: false }));
    render(<LineNotificationButton line="Azul" />);

    const button = screen.getByRole("button", { name: /Ativa as notificações nas Definições/ });
    expect(button.hasAttribute("disabled")).toBe(true);
    expect(button.getAttribute("aria-pressed")).toBe("false");
  });

  it("mostra a seleção e permite desativá-la", () => {
    const toggleLine = vi.fn(async () => true);
    useWebPushMock.mockReturnValue(webPushState({
      enabled: true,
      isLineSelected: () => true,
      toggleLine,
    }));
    render(<LineNotificationButton line="Azul" />);

    const button = screen.getByRole("button", { name: "Desativar alertas da Linha Azul" });
    expect(button.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(button);
    expect(toggleLine).toHaveBeenCalledExactlyOnceWith("Azul");
  });

  it("avisa quando a alteração falha e retira o aviso quando uma nova tentativa resulta", async () => {
    const toggleLine = vi.fn(async () => true).mockResolvedValueOnce(false);
    useWebPushMock.mockReturnValue(webPushState({ enabled: true, error: "Failed to fetch", toggleLine }));
    render(<LineNotificationButton line="Azul" />);
    const notice = screen.getByRole("status");
    expect(notice.textContent).toBe("");

    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(notice.textContent).toBe(
      "Não foi possível guardar a alteração dos alertas da Linha Azul.",
    ));

    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(toggleLine).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(notice.textContent).toBe(""));
  });

  it("não acrescenta a região de aviso onde não há notificações", () => {
    useWebPushMock.mockReturnValue(webPushState({ available: false }));
    render(<LineNotificationButton line="Hospital São João" />);

    expect(screen.queryByRole("status")).toBeNull();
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
