// @vitest-environment jsdom

import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getNetworkById } from "@/app/lib/metro/config";
import { useFavoriteGroups } from "@/app/(metro)/[network]/home/hooks/useFavoriteGroups";
import { createMemoryStorage } from "../../../../lib/memory-storage";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("useFavoriteGroups", () => {
  it("remove uma associação sem remover outra e depois remove globalmente", async () => {
    const network = getNetworkById("lisbon");
    const station = network.stations[0];
    const storage = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    });
    const { result } = renderHook(() => useFavoriteGroups(network));

    await waitFor(() => expect(result.current.groups).toHaveLength(1));

    let groupId: string | null = null;
    act(() => {
      groupId = result.current.addGroupAndSave("Casa", station, "Amarela toward-start");
    });
    act(() => {
      result.current.saveStation(station, "my-favorites", "Amarela toward-end");
    });

    expect(groupId).not.toBeNull();
    expect(result.current.groups.flatMap((group) => group.stationCodes)).toEqual([station.code, station.code]);
    expect(JSON.parse(localStorage.getItem("metro-favorite-groups-lisbon") || "null").groups).toEqual([
      {
        id: "my-favorites",
        name: "Os meus favoritos",
        stationCodes: [station.code],
        stationDirections: { [station.code]: "Amarela toward-end" },
      },
      {
        id: groupId,
        name: "Casa",
        stationCodes: [station.code],
        stationDirections: { [station.code]: "Amarela toward-start" },
      },
    ]);

    act(() => {
      result.current.toggleStation(groupId as string, station);
    });

    expect(result.current.groups.find((group) => group.id === "my-favorites")?.stationCodes).toEqual([station.code]);
    expect(result.current.groups.find((group) => group.id === groupId)?.stationCodes).toEqual([]);
    expect(JSON.parse(localStorage.getItem("metro-favorite-groups-lisbon") || "null").groups).toEqual(result.current.groups);

    act(() => {
      result.current.toggleFavorite(station);
    });

    expect(result.current.favoriteCodes).toEqual([]);
    expect(result.current.groups.every((group) => !group.stationCodes.includes(station.code))).toBe(true);
    const storedGroups = JSON.parse(localStorage.getItem("metro-favorite-groups-lisbon") || "null").groups;
    expect(storedGroups).toEqual(result.current.groups);
    expect(storedGroups.every((group: { stationCodes: string[] }) => !group.stationCodes.includes(station.code))).toBe(true);
  });
});

describe.each(["lisbon", "porto"] as const)("useFavoriteGroups com dois separadores (%s)", (networkId) => {
  const network = getNetworkById(networkId);
  const [station, otherStation] = network.stations;
  const storageKey = `metro-favorite-groups-${networkId}`;
  let storage = createMemoryStorage();

  beforeEach(() => {
    storage = createMemoryStorage();
    vi.stubGlobal("localStorage", storage);
  });

  afterEach(() => vi.restoreAllMocks());

  /** Cada hook montado representa um separador: partilham o armazenamento, mas não o estado. */
  function openTab() {
    return renderHook(() => useFavoriteGroups(network)).result;
  }

  function announceStorageChange(key: string | null = storageKey) {
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key }));
    });
  }

  function storedGroups(): { id: string; name: string; stationCodes: string[] }[] {
    return JSON.parse(storage.getItem(storageKey) || "null").groups;
  }

  function addGroup(tab: ReturnType<typeof openTab>, name: string) {
    let groupId: string | null = null;
    act(() => {
      groupId = tab.current.addGroup(name);
    });
    if (!groupId) throw new Error("O grupo não foi criado.");
    return groupId;
  }

  function blockWrites() {
    return vi.spyOn(storage, "setItem").mockImplementation(() => {
      throw new DOMException("O armazenamento está cheio.", "QuotaExceededError");
    });
  }

  it("preserva as alterações dos dois, mesmo antes de o evento storage chegar", () => {
    const firstTab = openTab();
    const secondTab = openTab();

    addGroup(secondTab, "Casa");
    act(() => firstTab.current.saveStation(station, "my-favorites"));

    expect(storedGroups().map((group) => group.name)).toEqual(["Os meus favoritos", "Casa"]);
    expect(storedGroups()[0].stationCodes).toEqual([station.code]);
    expect(firstTab.current.groups).toEqual(storedGroups());
  });

  it("mostra o que outro separador guardou sem voltar a gravar", () => {
    const firstTab = openTab();
    const secondTab = openTab();
    addGroup(secondTab, "Casa");
    const write = vi.spyOn(storage, "setItem");

    announceStorageChange("outra-chave");
    expect(firstTab.current.groups).toHaveLength(1);
    announceStorageChange();

    expect(firstTab.current.groups).toEqual(secondTab.current.groups);
    expect(write).not.toHaveBeenCalled();
  });

  it("fica sem favoritos quando outro separador apaga o armazenamento", () => {
    const tab = openTab();
    act(() => tab.current.saveStation(station, "my-favorites"));
    storage.removeItem(storageKey);

    announceStorageChange(null);

    expect(tab.current.favoriteCodes).toEqual([]);
  });

  it("não recria um grupo eliminado noutro separador ao mudar-lhe o nome", () => {
    const firstTab = openTab();
    const groupId = addGroup(firstTab, "Casa");
    const secondTab = openTab();
    act(() => secondTab.current.removeGroup(groupId));

    act(() => firstTab.current.renameGroup(groupId, "Trabalho"));
    expect(storedGroups().map((group) => group.id)).toEqual(["my-favorites"]);
  });

  it("guarda no grupo por defeito a estação destinada a um grupo eliminado noutro separador", () => {
    const firstTab = openTab();
    const groupId = addGroup(firstTab, "Casa");
    const secondTab = openTab();
    act(() => secondTab.current.removeGroup(groupId));

    act(() => firstTab.current.saveStation(station, groupId, "sentido"));

    expect(storedGroups()).toEqual([{
      id: "my-favorites",
      name: "Os meus favoritos",
      stationCodes: [station.code],
      stationDirections: { [station.code]: "sentido" },
    }]);
  });

  function storedDirection() {
    return JSON.parse(storage.getItem(storageKey) || "null").groups[0].stationDirections[station.code];
  }

  it("mantém o sentido ao guardar sem sentido e substitui-o quando há um novo", () => {
    const tab = openTab();
    act(() => tab.current.saveStation(station, "my-favorites", "sentido"));

    act(() => tab.current.saveStation(station, "my-favorites"));
    expect(storedDirection()).toBe("sentido");

    act(() => tab.current.saveStation(station, "my-favorites", "outro sentido"));
    expect(storedDirection()).toBe("outro sentido");
  });

  it("guarda uma estação nova sem sentido com o sentido vazio", () => {
    const tab = openTab();

    act(() => tab.current.saveStation(station, "my-favorites"));

    expect(storedDirection()).toBe("");
  });

  it("mantém o sentido gravado noutro separador ao guardar sem sentido", () => {
    const firstTab = openTab();
    const secondTab = openTab();
    act(() => secondTab.current.saveStation(station, "my-favorites", "sentido"));

    act(() => firstTab.current.saveStation(station, "my-favorites"));

    expect(storedDirection()).toBe("sentido");
  });

  it("não recupera o sentido antigo depois de remover e voltar a guardar", () => {
    const tab = openTab();
    act(() => tab.current.saveStation(station, "my-favorites", "sentido"));
    act(() => tab.current.toggleStation("my-favorites", station));

    act(() => tab.current.saveStation(station, "my-favorites"));

    expect(storedDirection()).toBe("");
  });

  it("não volta a guardar uma estação já removida noutro separador", () => {
    const firstTab = openTab();
    act(() => firstTab.current.saveStation(station, "my-favorites"));
    const secondTab = openTab();
    act(() => secondTab.current.toggleStation("my-favorites", station));

    act(() => firstTab.current.toggleStation("my-favorites", station));

    expect(storedGroups()[0].stationCodes).toEqual([]);
  });

  it("mantém no ecrã o que não conseguiu gravar e junta-o ao que outro separador guardou", () => {
    const firstTab = openTab();
    const secondTab = openTab();
    const blockedWrite = blockWrites();
    addGroup(firstTab, "Casa");
    expect(firstTab.current.storageError).toBe(true);
    blockedWrite.mockRestore();

    act(() => secondTab.current.saveStation(station, "my-favorites"));
    announceStorageChange();
    expect(firstTab.current.groups.map((group) => group.name)).toEqual(["Os meus favoritos", "Casa"]);
    expect(firstTab.current.favoriteCodes).toEqual([station.code]);
    expect(firstTab.current.storageError).toBe(true);

    act(() => firstTab.current.saveStation(otherStation, "my-favorites"));
    expect(firstTab.current.storageError).toBe(false);
    expect(storedGroups().map((group) => group.name)).toEqual(["Os meus favoritos", "Casa"]);
    expect(storedGroups()[0].stationCodes).toEqual([station.code, otherStation.code]);
  });

  it("mantém o ecrã e o aviso quando o armazenamento fica bloqueado", () => {
    const tab = openTab();
    act(() => tab.current.saveStation(station, "my-favorites"));
    blockWrites();
    vi.spyOn(storage, "getItem").mockImplementation(() => {
      throw new DOMException("Armazenamento bloqueado.", "SecurityError");
    });

    announceStorageChange();
    expect(tab.current.favoriteCodes).toEqual([station.code]);
    act(() => tab.current.saveStation(otherStation, "my-favorites"));

    expect(tab.current.favoriteCodes).toEqual([station.code, otherStation.code]);
    expect(tab.current.storageError).toBe(true);
  });

  function screenNames(tab: ReturnType<typeof openTab>) {
    return tab.current.groups.map((group) => group.name);
  }

  function storedNames() {
    return storedGroups().map((group) => group.name);
  }

  it("muda o ícone e a cor, e volta a ficar sem cor", () => {
    const tab = openTab();

    act(() => tab.current.updateGroupAppearance("my-favorites", { icon: "gym", color: "plum" }));
    expect(storedGroups()[0]).toMatchObject({ icon: "gym", color: "plum" });

    act(() => tab.current.updateGroupAppearance("my-favorites", { color: null }));
    expect(storedGroups()[0]).toMatchObject({ icon: "gym" });
    expect(storedGroups()[0]).not.toHaveProperty("color");
  });

  it("não recria um grupo eliminado noutro separador ao mudar-lhe o aspeto", () => {
    const firstTab = openTab();
    const groupId = addGroup(firstTab, "Casa");
    const secondTab = openTab();
    act(() => secondTab.current.removeGroup(groupId));

    act(() => firstTab.current.updateGroupAppearance(groupId, { color: "pink" }));

    expect(storedNames()).toEqual(["Os meus favoritos"]);
  });

  it("sobe e desce um grupo, incluindo o grupo por defeito, e nada faz nos extremos", () => {
    const tab = openTab();
    const groupId = addGroup(tab, "Casa");

    act(() => tab.current.moveGroup(groupId, "up"));
    expect(storedNames()).toEqual(["Casa", "Os meus favoritos"]);
    act(() => tab.current.moveGroup(groupId, "up"));
    act(() => tab.current.moveGroup("my-favorites", "down"));
    expect(storedNames()).toEqual(["Casa", "Os meus favoritos"]);
    act(() => tab.current.moveGroup(groupId, "down"));
    expect(screenNames(tab)).toEqual(["Os meus favoritos", "Casa"]);
  });

  /** Dois separadores com os grupos "Os meus favoritos", "Casa" e "Trabalho". */
  function openTabsWithThreeGroups() {
    const firstTab = openTab();
    const homeId = addGroup(firstTab, "Casa");
    const workId = addGroup(firstTab, "Trabalho");
    return { firstTab, secondTab: openTab(), homeId, workId };
  }

  it("não anda duas vezes quando outro separador já fez a mesma troca", () => {
    const { firstTab, secondTab, workId } = openTabsWithThreeGroups();
    act(() => secondTab.current.moveGroup(workId, "up"));

    act(() => firstTab.current.moveGroup(workId, "up"));

    expect(storedNames()).toEqual(["Os meus favoritos", "Trabalho", "Casa"]);
  });

  it("move em relação ao vizinho do ecrã quando outro separador reordenou", () => {
    const { firstTab, secondTab, homeId, workId } = openTabsWithThreeGroups();
    act(() => secondTab.current.moveGroup(homeId, "up"));

    act(() => firstTab.current.moveGroup(workId, "up"));

    expect(storedNames()).toEqual(["Trabalho", "Casa", "Os meus favoritos"]);
  });

  it.each(["grupo", "vizinho"])("não muda a ordem nem recria o %s eliminado noutro separador", (removed) => {
    const { firstTab, secondTab, homeId, workId } = openTabsWithThreeGroups();
    act(() => secondTab.current.removeGroup(removed === "grupo" ? workId : homeId));
    const namesAfterRemoval = storedNames();

    act(() => firstTab.current.moveGroup(workId, "up"));

    expect(storedNames()).toEqual(namesAfterRemoval);
  });

  it("volta a aplicar a ordem uma só vez depois de uma falha de escrita", () => {
    const { firstTab, workId } = openTabsWithThreeGroups();
    const blockedWrite = blockWrites();
    act(() => firstTab.current.moveGroup(workId, "up"));
    blockedWrite.mockRestore();

    act(() => firstTab.current.saveStation(station, "my-favorites"));

    expect(storedNames()).toEqual(["Os meus favoritos", "Trabalho", "Casa"]);
    expect(firstTab.current.groups).toEqual(storedGroups());
  });

  it("mantém a mesma referência das estações ao editar e reordenar grupos", () => {
    const tab = openTab();
    const groupId = addGroup(tab, "Casa");
    act(() => tab.current.saveStation(otherStation, "my-favorites"));
    act(() => tab.current.saveStation(station, groupId));
    const stations = tab.current.favoriteStations;

    act(() => tab.current.renameGroup(groupId, "Trabalho"));
    act(() => tab.current.updateGroupAppearance(groupId, { icon: "work", color: "brown" }));
    act(() => tab.current.moveGroup(groupId, "up"));
    expect(tab.current.favoriteStations).toBe(stations);
    expect(stations).toEqual([station, otherStation]);

    act(() => tab.current.toggleFavorite(station));
    expect(tab.current.favoriteStations).not.toBe(stations);
    expect(tab.current.favoriteStations).toEqual([otherStation]);
  });

  it("não perde o ecrã quando o conteúdo guardado fica corrompido", () => {
    const tab = openTab();
    act(() => tab.current.saveStation(station, "my-favorites"));
    storage.setItem(storageKey, "{ isto não é JSON");

    announceStorageChange();
    act(() => tab.current.saveStation(otherStation, "my-favorites"));

    expect(storedGroups()[0].stationCodes).toEqual([station.code, otherStation.code]);
  });
});
