// @vitest-environment jsdom

import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { JourneyMaintenance } from "@/app/(metro)/[network]/viagem/ui/JourneyMaintenance";

const router = vi.hoisted(() => ({ replace: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

describe("JourneyMaintenance", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    router.replace.mockClear();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("mostra o aviso e só volta ao início da rede ao fim de 5 segundos", () => {
    render(<JourneyMaintenance networkSlug="porto" />);
    expect(screen.getByRole("heading", { name: "Em manutenção" })).toBeTruthy();

    act(() => vi.advanceTimersByTime(4999));
    expect(router.replace).not.toHaveBeenCalled();

    act(() => vi.advanceTimersByTime(1));
    expect(router.replace).toHaveBeenCalledExactlyOnceWith("/porto");
  });

  it("cancela o redirecionamento ao sair do ecrã", () => {
    const { unmount } = render(<JourneyMaintenance networkSlug="lisboa" />);
    unmount();

    act(() => vi.advanceTimersByTime(5000));

    expect(router.replace).not.toHaveBeenCalled();
  });
});
