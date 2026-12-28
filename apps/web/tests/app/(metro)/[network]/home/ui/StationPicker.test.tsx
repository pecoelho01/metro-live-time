// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SaveStationMenu } from "@/app/(metro)/[network]/home/ui/StationPicker";
import { StationPicker } from "@/app/(metro)/[network]/home/ui/StationPicker";
import { getNetworkById } from "@/app/lib/metro/config";
import type { DeparturesViewState } from "@/app/(metro)/[network]/home/lib/types";
import type { FavoriteDepartureState } from "@/app/(metro)/[network]/home/hooks/useFavoriteDepartures";

const network = getNetworkById("lisbon");
const station = network.stations.find((item) => item.code === "MP")!;
const multiLineStation = network.stations.find((item) => item.code === "CG")!;
const otherStation = network.stations.find((item) => item.code !== station.code)!;
const departureGroups = [
  {
    directionKey: "Amarela toward-start",
    line: "Amarela",
    destination: "Odivelas",
    source: "live" as const,
    trains: [],
  },
  {
    directionKey: "Amarela toward-end",
    line: "Amarela",
    destination: "Rato",
    source: "estimated" as const,
    trains: [],
  },
];

afterEach(() => cleanup());

function emptyDepartures(): DeparturesViewState {
  return {
    groups: [],
    loading: false,
    estimatedFallback: false,
    updatedAt: null,
    refresh: vi.fn(async () => undefined),
  };
}

describe("SaveStationMenu", () => {
  it("usa o sentido escolhido e mantém IDs únicos quando há dois menus", () => {
    const onSave = vi.fn();
    const onAddGroupAndSave = vi.fn(() => "new-group");
    render(
      <>
        <SaveStationMenu
          station={station}
          isFavorite={false}
          groups={[{ id: "my-favorites", name: "Os meus favoritos", stationCodes: [] }, { id: "faculty", name: "Faculdade", stationCodes: [] }]}
          onToggle={vi.fn()}
          onSave={onSave}
          departureGroups={departureGroups}
          idPrefix="favorites-card"
          onAddGroupAndSave={onAddGroupAndSave}
        />
        <SaveStationMenu
          station={station}
          isFavorite={false}
          groups={[{ id: "my-favorites", name: "Os meus favoritos", stationCodes: [] }, { id: "faculty", name: "Faculdade", stationCodes: [] }]}
          onToggle={vi.fn()}
          onSave={onSave}
          departureGroups={departureGroups}
          idPrefix="station-results"
          onAddGroupAndSave={onAddGroupAndSave}
        />
      </>,
    );

    fireEvent.click(screen.getAllByRole("button", { name: "Guardar estação" })[0]);
    fireEvent.click(screen.getAllByRole("button", { name: "Guardar estação" })[1]);
    expect(document.querySelectorAll("#favorites-card-direction-choice")).toHaveLength(1);
    expect(document.querySelectorAll("#station-results-direction-choice")).toHaveLength(1);

    const firstDialog = screen.getAllByRole("dialog")[0];
    const direction = within(firstDialog).getByLabelText("Sentido");
    fireEvent.change(direction, { target: { value: "Amarela toward-end" } });
    const group = within(firstDialog).getByLabelText("Guardar num grupo");
    fireEvent.change(group, { target: { value: "faculty" } });
    fireEvent.click(within(firstDialog).getByRole("button", { name: "Guardar no grupo" }));

    expect(onSave).toHaveBeenCalledWith(station, "faculty", "Amarela toward-end");
    expect(within(firstDialog).getAllByRole("option", { name: "Os meus favoritos" })).toHaveLength(1);
    expect(within(firstDialog).getAllByRole("button", { name: "Guardar no grupo" })).toHaveLength(1);
  });

  it("reinicia a seleção de sentido quando muda de estação", () => {
    const onSave = vi.fn();
    const view = render(
      <SaveStationMenu
        key={station.code}
        station={station}
        isFavorite={false}
        groups={[]}
        onToggle={vi.fn()}
        onSave={onSave}
        departureGroups={departureGroups}
        idPrefix="station-results"
        onAddGroupAndSave={vi.fn(() => "new-group")}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Guardar/ }));
    fireEvent.change(screen.getByLabelText("Sentido"), { target: { value: "Amarela toward-end" } });
    view.rerender(
      <SaveStationMenu
        key={otherStation.code}
        station={otherStation}
        isFavorite={false}
        groups={[]}
        onToggle={vi.fn()}
        onSave={onSave}
        departureGroups={departureGroups}
        idPrefix="station-results"
        onAddGroupAndSave={vi.fn(() => "new-group")}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Guardar/ }));
    expect(screen.getByLabelText("Sentido")).toHaveProperty("value", "Amarela toward-start");
  });

  it("mantém a remoção do favorito e permite guardar noutro grupo e sentido", () => {
    const onSave = vi.fn();
    const onToggle = vi.fn();
    render(
      <SaveStationMenu
        station={station}
        isFavorite
        groups={[
          { id: "home", name: "Casa", stationCodes: [station.code], stationDirections: { [station.code]: "Amarela toward-start" } },
          { id: "faculty", name: "Faculdade", stationCodes: [] },
        ]}
        onToggle={onToggle}
        onSave={onSave}
        departureGroups={departureGroups}
        idPrefix="station-results"
        onAddGroupAndSave={vi.fn(() => "new-group")}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Abrir opções do favorito" }));
    expect(screen.getByRole("button", { name: "Remover dos favoritos" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remover dos favoritos" }));
    fireEvent.click(screen.getByRole("button", { name: "Abrir opções do favorito" }));
    fireEvent.change(screen.getByLabelText("Sentido"), { target: { value: "Amarela toward-end" } });
    fireEvent.change(screen.getByLabelText("Guardar num grupo"), { target: { value: "faculty" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar no grupo" }));

    expect(onToggle).toHaveBeenCalledWith(station);
    expect(onSave).toHaveBeenCalledWith(station, "faculty", "Amarela toward-end");
  });

  it("desativa Guardar no grupo quando o grupo escolhido é eliminado noutro separador", () => {
    const defaultGroup = { id: "my-favorites", name: "Os meus favoritos", stationCodes: [] };
    const menuProps = {
      station,
      isFavorite: false,
      onToggle: vi.fn(),
      onSave: vi.fn(),
      departureGroups,
      idPrefix: "station-results",
      onAddGroupAndSave: vi.fn(() => "new-group"),
    };
    const view = render(
      <SaveStationMenu {...menuProps} groups={[defaultGroup, { id: "faculty", name: "Faculdade", stationCodes: [] }]} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Guardar estação" }));
    fireEvent.change(screen.getByLabelText("Guardar num grupo"), { target: { value: "faculty" } });
    expect(screen.getByRole("button", { name: "Guardar no grupo" })).toHaveProperty("disabled", false);

    view.rerender(<SaveStationMenu {...menuProps} groups={[defaultGroup]} />);

    expect(screen.getByRole("button", { name: "Guardar no grupo" })).toHaveProperty("disabled", true);
  });

  it("fecha o pop-up sem guardar quando se carrega no X", () => {
    render(
      <SaveStationMenu
        station={station}
        isFavorite={false}
        groups={[]}
        onToggle={vi.fn()}
        onSave={vi.fn()}
        departureGroups={departureGroups}
        idPrefix="station-results"
        onAddGroupAndSave={vi.fn(() => "new-group")}
      />,
    );

    const trigger = screen.getByRole("button", { name: "Guardar estação" });
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("button", { name: "Fechar pop-up" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
  });

  it("fecha o pop-up sem guardar com o Escape, mesmo com o foco fora dele", () => {
    const onSave = vi.fn();
    const onAddGroupAndSave = vi.fn(() => "new-group");
    render(
      <SaveStationMenu
        station={station}
        isFavorite={false}
        groups={[]}
        onToggle={vi.fn()}
        onSave={onSave}
        departureGroups={departureGroups}
        idPrefix="station-results"
        onAddGroupAndSave={onAddGroupAndSave}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Guardar estação" }));
    fireEvent.keyDown(document.body, { key: "Enter" });
    expect(screen.getByRole("dialog")).toBeTruthy();
    fireEvent.keyDown(document.body, { key: "Escape" });

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onSave).not.toHaveBeenCalled();
    expect(onAddGroupAndSave).not.toHaveBeenCalled();
  });
});

describe("tempos nos favoritos", () => {
  it("aplica a cor da linha aos tempos Amarela e Verde", () => {
    const favoriteDepartures: FavoriteDepartureState = {
      loading: false,
      estimatedFallback: false,
      groups: [
        {
          directionKey: "Amarela toward-start",
          line: "Amarela",
          destination: "Odivelas",
          source: "live",
          trains: [{
            destination: "Odivelas",
            destinationCode: "OD",
            directionDestinationCode: "OD",
            line: "Amarela",
            vehicleId: "yellow-1",
            seconds: 240,
            minutes: null,
            time: null,
            source: "live",
          }],
        },
        {
          directionKey: "Verde toward-end",
          line: "Verde",
          destination: "Cais do Sodré",
          source: "live",
          trains: [{
            destination: "Cais do Sodré",
            destinationCode: "CS",
            directionDestinationCode: "CS",
            line: "Verde",
            vehicleId: "green-1",
            seconds: 120,
            minutes: null,
            time: null,
            source: "live",
          }],
        },
      ],
    };

    render(
      <StationPicker
        network={network}
        selectedStation={null}
        search=""
        suggestions={[]}
        locationMessage="Usar estação mais próxima"
        departures={emptyDepartures()}
        lineDisruptions={[]}
        favoriteStations={[multiLineStation]}
        favoriteGroups={[{
          id: "commute",
          name: "Deslocação",
          stationCodes: [multiLineStation.code],
        }]}
        favoriteDepartures={{ [multiLineStation.code]: favoriteDepartures }}
        storageError={false}
        isFavorite={() => true}
        onSearchChange={vi.fn()}
        onSearchSubmit={vi.fn()}
        onSelectCode={vi.fn()}
        onSelectStation={vi.fn()}
        onFindNearest={vi.fn()}
        onToggleFavorite={vi.fn()}
        onAddGroup={vi.fn(() => null)}
        onAddGroupAndSave={vi.fn(() => null)}
        onSaveStation={vi.fn()}
        onRenameGroup={vi.fn()}
        onRemoveGroup={vi.fn()}
        onToggleGroupStation={vi.fn()}
      />,
    );

    const timeCards = document.querySelectorAll(".favorite-direction-time");
    expect(timeCards[0]?.className).toContain("line-yellow");
    expect(timeCards[1]?.className).toContain("line-green");
    expect(timeCards[0]?.querySelector("strong")?.className).toContain("soon");
    expect(timeCards[1]?.querySelector("strong")?.className).toContain("now");
  });
});
