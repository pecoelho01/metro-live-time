// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { areDirectionsLoading, SaveStationMenu, StationPicker } from "@/app/(metro)/[network]/home/ui/StationPicker";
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
    isClosed: false,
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
          isLoadingDirections={false}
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
          isLoadingDirections={false}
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
        isLoadingDirections={false}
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
        isLoadingDirections={false}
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
        isLoadingDirections={false}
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
      isLoadingDirections: false,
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
        isLoadingDirections={false}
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
        isLoadingDirections={false}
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

describe("SaveStationMenu enquanto os sentidos carregam", () => {
  const defaultGroup = { id: "my-favorites", name: "Os meus favoritos", stationCodes: [] };

  function menuProps() {
    return {
      station,
      groups: [defaultGroup],
      onToggle: vi.fn(),
      onSave: vi.fn(),
      idPrefix: "station-results",
      onAddGroupAndSave: vi.fn(() => "new-group"),
    };
  }

  function fillForm(openButtonName: string) {
    fireEvent.click(screen.getByRole("button", { name: openButtonName }));
    fireEvent.change(screen.getByLabelText("Guardar num grupo"), { target: { value: defaultGroup.id } });
    fireEvent.change(screen.getByLabelText("Nome do novo grupo"), { target: { value: "Casa" } });
  }

  function saveButtons() {
    return [
      screen.getByRole("button", { name: "Guardar no grupo" }),
      screen.getByRole("button", { name: "Criar e guardar" }),
    ];
  }

  function saveWithBothButtons(openButtonName: string) {
    fireEvent.click(screen.getByRole("button", { name: "Guardar no grupo" }));
    fireEvent.click(screen.getByRole("button", { name: openButtonName }));
    fireEvent.click(screen.getByRole("button", { name: "Criar e guardar" }));
  }

  it.each([
    { state: "nova", isFavorite: false, openButtonName: "Guardar estação" },
    { state: "já guardada", isFavorite: true, openButtonName: "Abrir opções do favorito" },
  ])("só deixa guardar uma estação $state depois de chegarem os sentidos", ({ isFavorite, openButtonName }) => {
    const props = { ...menuProps(), isFavorite };
    const view = render(<SaveStationMenu {...props} departureGroups={[]} isLoadingDirections />);
    fillForm(openButtonName);

    expect(screen.getByRole("option", { name: "A carregar sentidos…" })).toBeTruthy();
    for (const button of saveButtons()) expect(button).toHaveProperty("disabled", true);

    view.rerender(<SaveStationMenu {...props} departureGroups={departureGroups} isLoadingDirections={false} />);
    saveWithBothButtons(openButtonName);

    expect(props.onSave).toHaveBeenCalledWith(station, defaultGroup.id, "Amarela toward-start");
    expect(props.onAddGroupAndSave).toHaveBeenCalledWith("Casa", station, "Amarela toward-start");
  });

  it("deixa guardar quando o carregamento termina sem sentidos", () => {
    const props = { ...menuProps(), isFavorite: false };
    render(<SaveStationMenu {...props} departureGroups={[]} isLoadingDirections={false} />);
    fillForm("Guardar estação");

    expect(screen.getByRole("option", { name: "Sentido indisponível" })).toBeTruthy();
    saveWithBothButtons("Guardar estação");

    expect(props.onSave).toHaveBeenCalledWith(station, defaultGroup.id, "");
    expect(props.onAddGroupAndSave).toHaveBeenCalledWith("Casa", station, "");
  });
});

describe("SaveStationMenu com a estação já guardada num grupo", () => {
  function openMenuAndChooseHome({ chosenDirection }: { chosenDirection?: string } = {}) {
    const onSave = vi.fn();
    const homeGroup = {
      id: "home",
      name: "Casa",
      stationCodes: [station.code],
      stationDirections: { [station.code]: "Amarela toward-end" },
    };
    render(
      <SaveStationMenu
        station={station}
        isFavorite
        groups={[homeGroup, { id: "faculty", name: "Faculdade", stationCodes: [] }]}
        onToggle={vi.fn()}
        onSave={onSave}
        departureGroups={departureGroups}
        isLoadingDirections={false}
        idPrefix="station-results"
        onAddGroupAndSave={vi.fn(() => "new-group")}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Abrir opções do favorito" }));
    if (chosenDirection) fireEvent.change(screen.getByLabelText("Sentido"), { target: { value: chosenDirection } });
    fireEvent.change(screen.getByLabelText("Guardar num grupo"), { target: { value: "home" } });
    return onSave;
  }

  it("propõe o sentido guardado no grupo escolhido e o primeiro num grupo sem a estação", () => {
    const onSave = openMenuAndChooseHome();
    expect(screen.getByLabelText("Sentido")).toHaveProperty("value", "Amarela toward-end");

    fireEvent.change(screen.getByLabelText("Guardar num grupo"), { target: { value: "faculty" } });
    expect(screen.getByLabelText("Sentido")).toHaveProperty("value", "Amarela toward-start");

    fireEvent.change(screen.getByLabelText("Guardar num grupo"), { target: { value: "home" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar no grupo" }));
    expect(onSave).toHaveBeenCalledWith(station, "home", "Amarela toward-end");
  });

  it("mantém o sentido que o utilizador já escolheu", () => {
    const onSave = openMenuAndChooseHome({ chosenDirection: "Amarela toward-start" });

    fireEvent.click(screen.getByRole("button", { name: "Guardar no grupo" }));

    expect(onSave).toHaveBeenCalledWith(station, "home", "Amarela toward-start");
  });
});

describe("areDirectionsLoading", () => {
  it.each([
    { moment: "no primeiro carregamento", loading: true, updatedAt: null, expected: true },
    { moment: "numa atualização periódica", loading: true, updatedAt: new Date(), expected: false },
    { moment: "depois de carregar", loading: false, updatedAt: new Date(), expected: false },
  ])("devolve $expected $moment, mesmo sem sentidos", ({ loading, updatedAt, expected }) => {
    expect(areDirectionsLoading({ ...emptyDepartures(), loading, updatedAt })).toBe(expected);
  });
});

type DepartureSource = "live" | "estimated";

function renderFavorite(favoriteDepartures: FavoriteDepartureState, savedDirectionKey?: string) {
  render(favoritePicker(favoriteDepartures, savedDirectionKey));
}

function favoritePicker(
  favoriteDepartures: FavoriteDepartureState,
  savedDirectionKey?: string,
  overrides: Partial<ComponentProps<typeof StationPicker>> = {},
) {
  return (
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
        stationDirections: savedDirectionKey ? { [multiLineStation.code]: savedDirectionKey } : {},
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
      onUpdateGroupAppearance={vi.fn()}
      onMoveGroup={vi.fn()}
      onToggleGroupStation={vi.fn()}
      {...overrides}
    />
  );
}

function favoriteDeparturesWithSources(sources: Record<string, DepartureSource>): FavoriteDepartureState {
  return {
    loading: false,
    estimatedFallback: !Object.values(sources).includes("live"),
    isClosed: false,
    groups: Object.entries(sources).map(([destination, source]) => ({
      directionKey: destination,
      line: "Amarela",
      destination,
      source,
      trains: [],
    })),
  };
}

/** Rótulo, nome acessível e destinos de cada secção de tempos do favorito. */
function favoriteSections() {
  return Array.from(document.querySelectorAll(".favorite-times"), (section) => ({
    label: section.querySelector(".favorite-times__label")?.textContent,
    accessibleName: section.getAttribute("aria-label"),
    destinations: Array.from(
      section.querySelectorAll(".favorite-direction-time__destination"),
      (destination) => destination.textContent,
    ),
  }));
}

function liveSection(destinations: string[]) {
  return { label: "Tempo real", accessibleName: "Tempos em tempo real", destinations };
}

function estimatedSection(destinations: string[]) {
  return { label: "Estimado", accessibleName: "Tempos estimados", destinations };
}

describe("tempos nos favoritos", () => {
  it("indica o metro encerrado num favorito, sem o rótulo dos tempos", () => {
    renderFavorite({ groups: [], loading: false, estimatedFallback: false, isClosed: true });

    expect(screen.getByText("Metro encerrado")).toBeTruthy();
    expect(screen.queryByText("Sem tempos")).toBeNull();
    expect(screen.queryByText("Tempo real")).toBeNull();
    expect(screen.queryByLabelText("Tempos em tempo real")).toBeNull();
  });

  it("aplica a cor da linha aos tempos Amarela e Verde", () => {
    const favoriteDepartures: FavoriteDepartureState = {
      loading: false,
      estimatedFallback: false,
      isClosed: false,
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

    renderFavorite(favoriteDepartures);

    const timeCards = document.querySelectorAll(".favorite-direction-time");
    expect(timeCards[0]?.className).toContain("line-yellow");
    expect(timeCards[1]?.className).toContain("line-green");
    expect(timeCards[0]?.querySelector("strong")?.className).toContain("soon");
    expect(timeCards[1]?.querySelector("strong")?.className).toContain("now");
  });

  it("separa os sentidos reais dos estimados", () => {
    renderFavorite(favoriteDeparturesWithSources({ Odivelas: "live", Rato: "estimated", Telheiras: "estimated" }));

    expect(favoriteSections()).toEqual([liveSection(["Odivelas"]), estimatedSection(["Rato", "Telheiras"])]);
  });

  it.each([
    { source: "live", expectedSection: liveSection(["Odivelas", "Rato"]) },
    { source: "estimated", expectedSection: estimatedSection(["Odivelas", "Rato"]) },
  ] as const)("mostra um único rótulo quando todos os sentidos são $source", ({ source, expectedSection }) => {
    renderFavorite(favoriteDeparturesWithSources({ Odivelas: source, Rato: source }));

    expect(favoriteSections()).toEqual([expectedSection]);
  });

  it("ignora no rótulo os sentidos que ficam fora do limite", () => {
    renderFavorite(favoriteDeparturesWithSources({
      Odivelas: "live",
      Rato: "live",
      Telheiras: "live",
      "Cais do Sodré": "estimated",
    }));

    expect(favoriteSections()).toEqual([liveSection(["Odivelas", "Rato", "Telheiras"])]);
  });

  it("com um sentido estimado guardado, mostra só o rótulo desse sentido", () => {
    renderFavorite(favoriteDeparturesWithSources({ Odivelas: "live", Rato: "estimated" }), "Rato");

    expect(favoriteSections()).toEqual([estimatedSection(["Rato"])]);
  });
});

describe("cartões dos grupos", () => {
  beforeEach(() => {
    // O jsdom não implementa o diálogo modal.
    HTMLDialogElement.prototype.showModal = function showModal() {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function close() {
      this.open = false;
    };
  });

  it("abre o diálogo do grupo pelo lápis, sem ações soltas no cartão", () => {
    renderFavorite(favoriteDeparturesWithSources({ Odivelas: "live" }));

    expect(screen.queryByRole("button", { name: "Eliminar" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Editar grupo Deslocação" }));

    const dialog = screen.getByRole("dialog", { name: "Editar grupo" });
    expect(within(dialog).getByRole("textbox", { name: "Nome" })).toHaveProperty("value", "Deslocação");
    expect(dialog.closest(".favorite-group")).toBeNull();
  });

  const departures = favoriteDeparturesWithSources({ Odivelas: "live" });
  const workGroup = { id: "work", name: "Trabalho", stationCodes: [multiLineStation.code] };
  const gymGroup = { id: "gym", name: "Ginásio", stationCodes: [] };

  function pickerWithGroups(overrides: Partial<ComponentProps<typeof StationPicker>>) {
    return favoritePicker(departures, undefined, { favoriteGroups: [workGroup, gymGroup], ...overrides });
  }

  it("fecha o diálogo quando o grupo desaparece, sem o reabrir se voltar", () => {
    const view = render(pickerWithGroups({}));
    fireEvent.click(screen.getByRole("button", { name: "Editar grupo Ginásio" }));

    view.rerender(pickerWithGroups({ favoriteGroups: [workGroup] }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement?.id).toBe("favorites-title");

    view.rerender(pickerWithGroups({}));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("passa o foco para a pesquisa quando a secção desaparece com o diálogo aberto", () => {
    const view = render(pickerWithGroups({}));
    fireEvent.click(screen.getByRole("button", { name: "Editar grupo Trabalho" }));

    view.rerender(pickerWithGroups({ favoriteGroups: [gymGroup], favoriteStations: [] }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement?.id).toBe("station-search");
  });
});

describe("favoritos à espera dos primeiros tempos", () => {
  const waiting: FavoriteDepartureState = { groups: [], loading: true, estimatedFallback: false, isClosed: false };
  const stations = [multiLineStation, station];
  const groups = [{
    id: "commute",
    name: "Deslocação",
    stationCodes: stations.map((favorite) => favorite.code),
    stationDirections: { [multiLineStation.code]: "Amarela toward-start" },
  }];
  const departureStates = Object.fromEntries(stations.map((favorite) => [favorite.code, waiting]));

  function renderWaitingFavorites(overrides: Partial<ComponentProps<typeof StationPicker>> = {}) {
    return render(favoritePicker(waiting, undefined, {
      favoriteStations: stations,
      favoriteGroups: groups,
      favoriteDepartures: departureStates,
      ...overrides,
    }));
  }

  it("mostra um comboio em cada favorito e um só texto, sem dizer que são tempos reais", () => {
    renderWaitingFavorites();

    expect(document.querySelectorAll(".waiting-mini-track")).toHaveLength(2);
    expect(screen.getAllByRole("status").map((status) => status.textContent)).toEqual(["À procura dos próximos metros…"]);
    expect(screen.queryByText("Tempo real")).toBeNull();
    expect(screen.queryByLabelText("Tempos em tempo real")).toBeNull();
    expect(screen.queryByText("…")).toBeNull();
    document.querySelectorAll(".favorite-times").forEach((times) => {
      expect(times.getAttribute("aria-hidden")).toBe("true");
    });
  });

  it("usa a linha do sentido guardado ou a primeira da estação", () => {
    renderWaitingFavorites();

    const trainClasses = Array.from(document.querySelectorAll(".waiting-train"), (train) => train.className);
    // Campo Grande tem o sentido Amarela guardado; Marquês de Pombal não tem sentido guardado.
    expect(trainClasses).toEqual(["waiting-train line-yellow", "waiting-train line-blue"]);
  });

  it("no Porto não mostra comboios nem o texto da espera", () => {
    const porto = getNetworkById("porto");
    const [portoStation] = porto.stations;
    renderWaitingFavorites({
      network: porto,
      favoriteStations: [portoStation],
      favoriteGroups: [{ id: "commute", name: "Deslocação", stationCodes: [portoStation.code] }],
      favoriteDepartures: { [portoStation.code]: waiting },
    });

    expect(document.querySelector(".waiting-mini-track")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
  });
});
