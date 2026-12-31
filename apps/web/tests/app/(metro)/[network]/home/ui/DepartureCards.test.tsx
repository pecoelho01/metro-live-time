// @vitest-environment jsdom

import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DepartureCards } from "@/app/(metro)/[network]/home/ui/DepartureCards";
import { getNetworkById } from "@/app/lib/metro/config";
import type { Station } from "@/app/lib/metro/types";

const WAITING_TEXT = "À procura dos próximos metros…";
const SLOW_WAITING_TEXT = "Está a demorar mais do que o normal…";

const network = getNetworkById("lisbon");
const porto = getNetworkById("porto");
const [station] = network.stations;
const twoLineStation = findStation("MP");
const oneLineStation = findStation("OR");

function findStation(code: string) {
  const found = network.stations.find((candidate) => candidate.code === code);
  if (!found) throw new Error(`Estação ${code} inexistente.`);
  return found;
}

function waitingCards(selectedStation: Station) {
  return <DepartureCards groups={[]} station={selectedStation} network={network} isFirstLoad isClosed={false} />;
}

function trainClasses() {
  return Array.from(document.querySelectorAll(".waiting-train"), (train) => train.className);
}

afterEach(() => cleanup());

describe("cartões de partidas com o metro encerrado", () => {
  it.each([true, false])("mostra o aviso sem esqueleto (primeira carga: %s)", (isFirstLoad) => {
    render(<DepartureCards groups={[]} station={station} network={network} isFirstLoad={isFirstLoad} isClosed />);

    expect(screen.getByText("Metro encerrado.")).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
  });
});

describe("espera pelos primeiros tempos", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("mostra o comboio no lugar do primeiro cartão, com um só anúncio e o desenho escondido", () => {
    render(waitingCards(twoLineStation));

    expect(screen.getByRole("status").textContent).toBe(WAITING_TEXT);
    expect(screen.queryByText("Metro encerrado.")).toBeNull();
    expect(document.querySelector(".waiting-track")?.getAttribute("aria-hidden")).toBe("true");
    // Um cartão invisível dá a altura ao comboio; os outros três continuam à vista.
    expect(document.querySelectorAll(".departure-cards-skeleton > article")).toHaveLength(3);
    expect(document.querySelectorAll(".waiting-card > article")).toHaveLength(1);
  });

  it("passa um comboio por linha, na cor da linha", () => {
    const view = render(waitingCards(twoLineStation));
    expect(trainClasses()).toEqual(["waiting-train line-blue", "waiting-train line-yellow"]);

    view.rerender(waitingCards(oneLineStation));
    expect(trainClasses()).toEqual(["waiting-train line-red"]);
  });

  it("muda o texto aos 4 s e volta ao inicial noutra estação", () => {
    const view = render(waitingCards(twoLineStation));

    act(() => vi.advanceTimersByTime(3_999));
    expect(screen.getByRole("status").textContent).toBe(WAITING_TEXT);
    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByRole("status").textContent).toBe(SLOW_WAITING_TEXT);

    view.rerender(waitingCards(oneLineStation));
    expect(screen.getByRole("status").textContent).toBe(WAITING_TEXT);
  });

  it("não deixa o temporizador ligado quando os cartões saem", () => {
    const view = render(waitingCards(twoLineStation));
    view.unmount();

    expect(vi.getTimerCount()).toBe(0);
  });

  it("numa atualização sem partidas mostra a mensagem, sem comboio nem esqueleto", () => {
    render(<DepartureCards groups={[]} station={station} network={network} isFirstLoad={false} isClosed={false} />);

    expect(screen.getByText("Sem tempos disponíveis para esta estação neste momento.")).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("no Porto mantém o esqueleto, sem comboio", () => {
    const [portoStation] = porto.stations;
    render(<DepartureCards groups={[]} station={portoStation} network={porto} isFirstLoad isClosed={false} />);

    expect(screen.getByRole("status", { name: "A consultar os próximos metros" })).toBeTruthy();
    expect(document.querySelector(".waiting-track")).toBeNull();
  });
});
