/** @vitest-environment jsdom */

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ServiceStatusPayload } from "@/app/lib/service-status.types";
import { ServiceStatusDashboard } from "@/app/status/ui/ServiceStatusDashboard";
import { EMPTY_SERVICE_STATUS_RESPONSE, SERVICE_STATUS_RESPONSE } from "../../../e2e/fixtures/api-mocks";

async function renderDashboard(respond: () => Promise<Response>) {
  vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockImplementation(respond));
  const rendered = render(<ServiceStatusDashboard />);
  await act(async () => {});
  return rendered;
}

function respondWith(payload: ServiceStatusPayload) {
  return async () => Response.json(payload);
}

describe("ServiceStatusDashboard", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("anuncia o carregamento sem mostrar fontes nem incidentes", async () => {
    await renderDashboard(() => new Promise(() => {}));

    expect(screen.getByRole("status").textContent).toBe("A consultar o estado das fontes…");
    expect(screen.queryByRole("heading")).toBeNull();
    expect(screen.getByRole("button").textContent).toContain("A atualizar…");
  });

  it("mostra o erro sem dados e deixa tentar de novo", async () => {
    await renderDashboard(async () => new Response("", { status: 500 }));

    expect(screen.getByRole("status").textContent)
      .toBe("Não foi possível consultar o estado das fontes de dados.");
    expect(screen.queryByRole("listitem")).toBeNull();
    expect(screen.getByRole("button", { name: "Atualizar" })).toHaveProperty("disabled", false);
  });

  it("mostra o resumo, as fontes pela ordem certa e o incidente em curso primeiro", async () => {
    const reversed = { ...SERVICE_STATUS_RESPONSE, services: [...SERVICE_STATUS_RESPONSE.services].reverse() };
    const { container } = await renderDashboard(respondWith(reversed));

    expect(screen.getByRole("heading", { level: 2, name: "Fontes de dados com problemas" })).toBeDefined();
    expect(screen.getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent)).toEqual([
      "Tempos de espera",
      "Estado das linhas",
      "Elevadores",
      "Estado das linhas",
      "Tempos de espera",
    ]);
    expect(screen.getAllByRole("img")).toHaveLength(3);
    expect(container.querySelectorAll("[role=img] > span")).toHaveLength(270);
    expect(container.textContent).toContain("99,96% de disponibilidade");
    expect(container.textContent).toContain("Em curso");
  });

  it("mostra o estado, o histórico e as datas de cada fonte", async () => {
    const { container } = await renderDashboard(respondWith(SERVICE_STATUS_RESPONSE));

    const lineStatus = screen.getAllByRole("listitem")
      .find((item) => item.querySelector("h3")?.textContent === "Estado das linhas");
    if (!lineStatus) throw new Error("Falta a fonte do estado das linhas.");
    const chart = within(lineStatus).getByRole("img");

    expect(within(lineStatus).getByText("Com problemas")).toBeDefined();
    expect(chart.getAttribute("aria-label"))
      .toBe("Histórico de 90 dias: 87 operacionais, 1 com problemas, 2 sem dados");
    expect(chart.firstElementChild?.getAttribute("data-status")).toBe("no_data");
    expect(chart.lastElementChild?.getAttribute("data-status")).toBe("degraded");
    expect(within(lineStatus).getByText("18 de outubro")).toBeDefined();
    expect(within(lineStatus).getByText("15 de janeiro")).toBeDefined();
    expect(container.textContent).toContain("Última verificação: 15 de janeiro às 11:59");
  });

  it("com uma só fonte sem dados, o resumo não diz que faltam todas", async () => {
    const services = SERVICE_STATUS_RESPONSE.services.map((service) => (
      { ...service, status: service.id === "elevators" ? "no_data" as const : "operational" as const }
    ));
    await renderDashboard(respondWith({ ...SERVICE_STATUS_RESPONSE, status: "no_data", services }));

    expect(screen.getByRole("heading", { level: 2, name: "Sem dados de uma ou mais fontes" })).toBeDefined();
    expect(screen.getAllByText("Sem dados", { selector: ".service-status__service p" })).toHaveLength(1);
    expect(screen.getAllByText("Operacional")).toHaveLength(2);
  });

  it("mostra o progresso da atualização pedida sem esconder os dados", async () => {
    await renderDashboard(respondWith(SERVICE_STATUS_RESPONSE));
    let respond = () => {};
    vi.mocked(fetch).mockImplementationOnce(() => new Promise((resolve) => {
      respond = () => resolve(Response.json(SERVICE_STATUS_RESPONSE));
    }));

    fireEvent.click(screen.getByRole("button", { name: "Atualizar" }));

    expect(screen.getByRole("button", { name: "A atualizar…" })).toHaveProperty("disabled", true);
    expect(screen.getAllByRole("img")).toHaveLength(3);

    await act(async () => respond());

    expect(screen.getByRole("button", { name: "Atualizar" })).toHaveProperty("disabled", false);
  });

  it("sem medições, não mostra percentagens", async () => {
    const { container } = await renderDashboard(respondWith(EMPTY_SERVICE_STATUS_RESPONSE));

    expect(container.textContent).toContain("Ainda não há medições.");
    expect(container.textContent).toContain("Ainda não há histórico de incidentes.");
    expect(container.textContent).toContain("Disponibilidade: sem dados");
    expect(container.textContent).not.toContain("%");
  });

  it("sem dias e sem incidentes, diz que ainda não há histórico", async () => {
    const services = SERVICE_STATUS_RESPONSE.services.map((service) => ({ ...service, days: [] }));
    const { container } = await renderDashboard(respondWith({ ...SERVICE_STATUS_RESPONSE, services, incidents: [] }));

    expect(screen.queryByRole("img")).toBeNull();
    expect(container.textContent).toContain("Ainda não há histórico.");
    expect(container.textContent).toContain("Sem incidentes registados.");
  });
});
