/** @vitest-environment jsdom */

import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ServiceStatus } from "@/app/lib/service-status.types";
import { SERVICE_STATUS_REFRESH_MS, useServiceStatus } from "@/app/status/hooks/useServiceStatus";
import { setTabHidden } from "../../../helpers/tab-visibility";

const fetchMock = vi.fn<typeof fetch>();

function payload(status: ServiceStatus) {
  const services = ["waiting-times", "line-status", "elevators"].map((id) => (
    { id, status, uptimePercentage: null, days: [] }
  ));
  return { status, checkedAt: null, services, incidents: [] };
}

function advanceTime(milliseconds: number) {
  return act(() => vi.advanceTimersByTimeAsync(milliseconds));
}

async function renderServiceStatus() {
  const { result } = renderHook(() => useServiceStatus());
  await advanceTime(0);
  return result;
}

describe("useServiceStatus", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    fetchMock.mockReset();
    fetchMock.mockImplementation(async () => Response.json(payload("operational")));
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    cleanup();
    setTabHidden(false);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("pede o estado ao entrar e a cada 60 s", async () => {
    const result = await renderServiceStatus();

    expect(fetchMock).toHaveBeenCalledWith("/api/service-status", { cache: "no-store" });
    expect(result.current).toMatchObject({ payload: payload("operational"), loading: false, error: false });

    await advanceTime(2 * SERVICE_STATUS_REFRESH_MS);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("não pede o estado com o separador escondido", async () => {
    await renderServiceStatus();
    setTabHidden(true);

    await advanceTime(2 * SERVICE_STATUS_REFRESH_MS);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each<[string, () => Promise<Response>]>([
    ["a rede em baixo", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["um 404 em HTML", async () => new Response("<html></html>", { status: 404 })],
    ["um erro do servidor com um corpo válido", async () => Response.json(payload("outage"), { status: 503 })],
    ["JSON inválido", async () => new Response("{")],
    ["um payload inválido", async () => Response.json({ status: "operational" })],
  ])("assinala o erro com %s", async (_problem, respond) => {
    fetchMock.mockImplementation(respond);

    const result = await renderServiceStatus();

    expect(result.current).toMatchObject({ payload: null, loading: false, error: true });
  });

  it("mantém os dados depois de uma falha e retira o erro quando recupera", async () => {
    const result = await renderServiceStatus();

    fetchMock.mockImplementationOnce(async () => new Response("", { status: 500 }));
    await advanceTime(SERVICE_STATUS_REFRESH_MS);
    expect(result.current).toMatchObject({ payload: payload("operational"), error: true });

    await advanceTime(SERVICE_STATUS_REFRESH_MS);
    expect(result.current.error).toBe(false);
  });

  it("ignora uma resposta atrasada quando um pedido mais recente já terminou", async () => {
    let respondLate = () => {};
    fetchMock.mockImplementationOnce(() => new Promise((resolve) => {
      respondLate = () => resolve(Response.json(payload("outage")));
    }));
    const result = await renderServiceStatus();

    await act(() => result.current.refresh());
    await act(async () => respondLate());

    expect(result.current.payload?.status).toBe("operational");
  });
});
