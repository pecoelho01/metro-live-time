// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startVisiblePolling } from "@/app/(metro)/[network]/lib/visible-polling";
import { setTabHidden } from "../../../../helpers/tab-visibility";

const INTERVAL_MS = 10_000;

let stopPolling = () => {};
let lastRequestAt = 0;
const refresh = vi.fn(async () => {
  lastRequestAt = Date.now();
});

beforeEach(() => {
  vi.useFakeTimers();
  // Equivale ao pedido inicial, que fica a cargo de quem usa o polling.
  lastRequestAt = Date.now();
  stopPolling = startVisiblePolling({ refresh, intervalMs: INTERVAL_MS, getLastRequestAt: () => lastRequestAt });
});

afterEach(() => {
  stopPolling();
  setTabHidden(false);
  refresh.mockClear();
  vi.useRealTimers();
});

describe("polling enquanto a página está visível", () => {
  it("atualiza uma vez por intervalo", () => {
    vi.advanceTimersByTime(INTERVAL_MS * 6);

    expect(refresh).toHaveBeenCalledTimes(6);
  });

  it("conta o primeiro intervalo a partir de um pedido começado antes", () => {
    stopPolling();
    lastRequestAt = Date.now() - 4_000;
    stopPolling = startVisiblePolling({ refresh, intervalMs: INTERVAL_MS, getLastRequestAt: () => lastRequestAt });

    vi.advanceTimersByTime(INTERVAL_MS - 4_000 - 1);
    expect(refresh).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(refresh).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(INTERVAL_MS);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("não atualiza com a página escondida", () => {
    setTabHidden(true);
    vi.advanceTimersByTime(INTERVAL_MS * 6);

    expect(refresh).not.toHaveBeenCalled();
  });

  it("atualiza logo ao voltar de uma ausência longa e só repete um intervalo depois", () => {
    setTabHidden(true);
    vi.advanceTimersByTime(INTERVAL_MS * 1.5);

    setTabHidden(false);
    expect(refresh).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(INTERVAL_MS - 1);
    expect(refresh).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("não faz um pedido extra ao voltar de uma ausência curta e mantém o intervalo", () => {
    vi.advanceTimersByTime(2_000);
    setTabHidden(true);
    vi.advanceTimersByTime(4_000);
    setTabHidden(false);
    expect(refresh).not.toHaveBeenCalled();

    vi.advanceTimersByTime(4_000);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("só atualiza ao voltar quando passou mais do que um intervalo", () => {
    setTabHidden(true);
    vi.advanceTimersByTime(INTERVAL_MS);
    setTabHidden(false);
    expect(refresh).not.toHaveBeenCalled();

    setTabHidden(true);
    vi.advanceTimersByTime(1);
    setTabHidden(false);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("deixa de reagir ao tempo e ao regresso depois de parar", () => {
    stopPolling();
    setTabHidden(true);
    vi.advanceTimersByTime(INTERVAL_MS * 2);
    setTabHidden(false);
    vi.advanceTimersByTime(INTERVAL_MS * 2);

    expect(refresh).not.toHaveBeenCalled();
  });

  it("também para depois de um regresso ter recomeçado o intervalo", () => {
    setTabHidden(true);
    vi.advanceTimersByTime(INTERVAL_MS * 2);
    setTabHidden(false);
    stopPolling();
    vi.advanceTimersByTime(INTERVAL_MS * 2);

    expect(refresh).toHaveBeenCalledTimes(1);
  });
});
