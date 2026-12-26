"use client";

import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useDepartures } from "@/app/(metro)/[network]/home/hooks/useDepartures";
import { useNetworkStatus } from "@/app/(metro)/[network]/ui/NetworkStatusProvider";
import { isLineInterrupted, type LineStatus } from "@/app/(metro)/[network]/lib/status-utils";
import {
  resolveStationSearch,
  suggestStationMatches,
} from "@/app/(metro)/[network]/home/lib/station-search";
import { getLineDisruptions } from "@/app/(metro)/[network]/home/lib/line-disruptions";
import { StationPicker } from "@/app/(metro)/[network]/home/ui/StationPicker";
import { StationResults } from "@/app/(metro)/[network]/home/ui/StationResults";
import { useFavoriteGroups } from "@/app/(metro)/[network]/home/hooks/useFavoriteGroups";
import { useFavoriteDepartures } from "@/app/(metro)/[network]/home/hooks/useFavoriteDepartures";
import { useIsMobileLayout } from "@/app/(metro)/[network]/home/hooks/useIsMobileLayout";
import { stationSlug } from "@/app/lib/metro/routing";
import type { NetworkConfig, Station } from "@/app/lib/metro/types";
import "@/app/(metro)/[network]/home/ui/departures.css";
import "@/app/(metro)/[network]/home/ui/outage.css";
import "@/app/(metro)/[network]/home/ui/stations.css";

const DEFAULT_LOCATION_MESSAGE = "Usar estação mais próxima";
// Constante para manter a mesma referência entre renders e não reiniciar o efeito dos favoritos.
const NO_STATIONS: Station[] = [];

function geolocationErrorMessage(error: GeolocationPositionError) {
  switch (error.code) {
    case error.PERMISSION_DENIED:
      return "Permite a localização";
    case error.TIMEOUT:
      return "A localização demorou. Tenta de novo";
    default:
      return "Localização indisponível";
  }
}

export function StationExplorer({ network, initialStation = null }: {
  network: NetworkConfig;
  initialStation?: Station | null;
}) {
  const router = useRouter();
  const [selectedStation, setSelectedStation] =
    useState<Station | null>(initialStation);
  const [search, setSearch] = useState(initialStation?.name || "");
  const [locationMessage, setLocationMessage] =
    useState(DEFAULT_LOCATION_MESSAGE);
  const departures = useDepartures(selectedStation, network);
  const { lines: lineStatuses } = useNetworkStatus();
  const favorites = useFavoriteGroups(network);
  const isMobileLayout = useIsMobileLayout();
  // Em mobile, a página da estação esconde os favoritos: não vale a pena pedir os seus tempos.
  // O CSS também os esconde em desktop, mas aí os pedidos mantêm-se de propósito.
  const shouldSkipFavorites = selectedStation !== null && isMobileLayout;
  const favoriteDepartures = useFavoriteDepartures(
    shouldSkipFavorites ? NO_STATIONS : favorites.favoriteStations,
    network,
  );
  const lineDisruptions = getLineDisruptions(network, lineStatuses);

  useEffect(() => {
    // A navegação pode fornecer uma estação inicial diferente sem remontar o explorador.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSelectedStation(initialStation);
    setSearch(initialStation?.name || "");
  }, [initialStation]);

  const stationSuggestions = useMemo(
    () => {
      if (search === selectedStation?.name) {
        return [];
      }

      return suggestStationMatches(search, network);
    },
    [network, search, selectedStation],
  );

  function selectStation(station: Station) {
    setSelectedStation(station);
    setSearch(station.name);

    const destination = (`/${network.slug}/estacoes/${stationSlug(station, network)}`) as Route;
    router.push(destination);
  }

  function changeSearch(value: string) {
    setSearch(value);
  }

  function submitSearch(value: string) {
    const matchingStation = resolveStationSearch(value, network);
    if (matchingStation) {
      selectStation(matchingStation);
    }
  }

  function selectStationByCode(code: string) {
    const station = network.stations.find((candidate) => candidate.code === code);
    if (station) {
      selectStation(station);
    }
  }

  function locateNearestStation() {
    if (!navigator.geolocation) {
      setLocationMessage("Localização indisponível");
      return;
    }

    setLocationMessage("A procurar…");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        void import("@/app/(metro)/[network]/home/lib/nearest-station")
          .then(({ findNearestStation }) => {
            const nearest = findNearestStation([coords.latitude, coords.longitude], network);
            if (!nearest) {
              setLocationMessage("Sem estação encontrada");
              return;
            }

            selectStation(nearest.station);
            setLocationMessage(
              `Estação mais próxima: ${nearest.station.name}, `
              + `a cerca de ${Math.round(nearest.distance)} m.`,
            );
          })
          .catch(() => {
            setLocationMessage("Localização indisponível");
          });
      },
      (error) => setLocationMessage(geolocationErrorMessage(error)),
      {
        enableHighAccuracy: true,
        timeout: 10_000,
      },
    );
  }

  if (networkHasFullOutage(network, lineStatuses)) {
    return <FullOutage />;
  }

  return (
    <section
      id="homeView"
      className={`view active${selectedStation ? " station-selected" : ""}`}
    >
      <StationPicker
        network={network}
        selectedStation={selectedStation}
        search={search}
        suggestions={stationSuggestions}
        locationMessage={locationMessage}
        departures={departures}
        lineDisruptions={lineDisruptions}
        favoriteStations={favorites.favoriteStations}
        favoriteGroups={favorites.groups}
        favoriteDepartures={favoriteDepartures}
        storageError={favorites.storageError}
        isFavorite={favorites.isFavorite}
        onSearchChange={changeSearch}
        onSearchSubmit={submitSearch}
        onSelectCode={selectStationByCode}
        onSelectStation={selectStation}
        onFindNearest={locateNearestStation}
        onToggleFavorite={favorites.toggleFavorite}
        onAddGroup={favorites.addGroup}
        onAddGroupAndSave={favorites.addGroupAndSave}
        onSaveStation={favorites.saveStation}
        onRenameGroup={favorites.renameGroup}
        onRemoveGroup={favorites.removeGroup}
        onToggleGroupStation={favorites.toggleStation}
      />
      <StationResults
        network={network}
        station={selectedStation}
        departures={departures}
        isFavorite={selectedStation
          ? favorites.isFavorite(selectedStation)
          : false}
        storageError={favorites.storageError}
        onToggleFavorite={favorites.toggleFavorite}
        favoriteGroups={favorites.groups}
        onSaveStation={favorites.saveStation}
        onAddGroupAndSave={favorites.addGroupAndSave}
      />
    </section>
  );
}

function FullOutage() {
  return (
    <section className="view active outage-view">
      <section className="outage-panel">
        <div className="topbar outage-topbar">
          <div>
            <p className="eyebrow">Aviso de circulação</p>
            <h1>Metro de Lisboa fora de serviço</h1>
          </div>
        </div>
        <p className="outage-copy">
          As quatro linhas do Metro de Lisboa estão fora de serviço neste
          momento. A pesquisa de estações fica indisponível até a circulação
          ser retomada.
        </p>
      </section>
    </section>
  );
}

function networkHasFullOutage(network: NetworkConfig, lineStatuses: LineStatus[]): boolean {
  return (
    network.id === "lisbon"
    && lineStatuses.length === network.statusLines.length
    && lineStatuses.every(({ value }) => isLineInterrupted(value))
  );
}
