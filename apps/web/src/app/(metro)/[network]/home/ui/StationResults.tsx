import type { Route } from "next";
import Link from "next/link";
import { RefreshButton } from "@/app/ui/RefreshButton";
import { DepartureCards } from "@/app/(metro)/[network]/home/ui/DepartureCards";
import { StationDetails } from "@/app/(metro)/[network]/home/ui/StationDetails";
import type { DeparturesViewState } from "@/app/(metro)/[network]/home/lib/types";
import type { DepartureGroup } from "@/app/(metro)/[network]/lib/departures";
import type { NetworkConfig, Station } from "@/app/lib/metro/types";
import type { FavoriteGroup } from "@/app/(metro)/[network]/home/lib/favorite-groups";
import { getStationDisruptions } from "@/app/(metro)/[network]/home/lib/line-disruptions";
import type { LineStatus } from "@/app/(metro)/[network]/lib/status-utils";
import {
  areDirectionsLoading,
  LineDisruptionWarning,
  SaveStationMenu,
} from "@/app/(metro)/[network]/home/ui/StationPicker";

export function StationResults({
  network,
  station,
  departures,
  lineDisruptions,
  isFavorite,
  storageError,
  onToggleFavorite,
  favoriteGroups,
  onSaveStation,
  onAddGroupAndSave,
}: {
  network: NetworkConfig;
  station: Station | null;
  departures: DeparturesViewState;
  lineDisruptions: LineStatus[];
  isFavorite: boolean;
  storageError: boolean;
  onToggleFavorite: (station: Station) => void;
  favoriteGroups: FavoriteGroup[];
  onSaveStation: (station: Station, groupId: string, direction?: string) => void;
  onAddGroupAndSave: (name: string, station: Station, direction?: string) => string | null;
}) {
  return (
    <section className={`results${station ? " visible" : ""}`}>
      {station ? (
        <>
          <SelectedStationHeader
            station={station}
            network={network}
            loading={departures.loading}
            isFavorite={isFavorite}
            onRefresh={departures.refresh}
            onToggleFavorite={onToggleFavorite}
            favoriteGroups={favoriteGroups}
            onSaveStation={onSaveStation}
            departureGroups={departures.groups}
            isLoadingDirections={areDirectionsLoading(departures)}
            onAddGroupAndSave={onAddGroupAndSave}
          />
          <LineDisruptionWarning
            network={network}
            disruptions={getStationDisruptions(station, lineDisruptions)}
          />
          <div>
            {/* A região existe sempre, para os leitores de ecrã anunciarem o aviso quando ele aparece. */}
            <div role="status">
              {storageError ? (
                <p className="notice">Não foi possível guardar os favoritos neste browser.</p>
              ) : null}
            </div>
            <StationDetails
              station={station}
              network={network}
              times={(
                <>
                  {departures.estimatedFallback ? (
                    <div className="notice">
                      {estimatedDataMessage(network)}
                    </div>
                  ) : null}
                  <DepartureCards
                    groups={departures.groups}
                    station={station}
                    network={network}
                    isFirstLoad={areDirectionsLoading(departures)}
                    isClosed={departures.isClosed}
                  />
                </>
              )}
            />
          </div>
        </>
      ) : null}
    </section>
  );
}

function SelectedStationHeader({
  station,
  network,
  loading,
  isFavorite,
  onRefresh,
  onToggleFavorite,
  favoriteGroups,
  onSaveStation,
  departureGroups,
  isLoadingDirections,
  onAddGroupAndSave,
}: {
  station: Station;
  network: NetworkConfig;
  loading: boolean;
  isFavorite: boolean;
  onRefresh: () => Promise<void>;
  onToggleFavorite: (station: Station) => void;
  favoriteGroups: FavoriteGroup[];
  onSaveStation: (station: Station, groupId: string, direction?: string) => void;
  departureGroups: DepartureGroup[];
  isLoadingDirections: boolean;
  onAddGroupAndSave: (name: string, station: Station, direction?: string) => string | null;
}) {
  return (
    <div className="selected">
      <div>
        <p
          className="selected-lines"
          role="img"
          aria-label={station.lines.join(", ")}
        >
          {station.lines.map((line) => (
            <span
              className={`selected-line ${network.lineClass[line] || ""}`}
              key={line}
              aria-hidden="true"
            />
          ))}
        </p>
        <h2>{station.name}</h2>
      </div>
      <div className="selected-actions">
        <RefreshButton
          loading={loading}
          onRefresh={() => void onRefresh()}
        />
        <SaveStationMenu
          key={`station-results-${station.code}`}
          station={station}
          isFavorite={isFavorite}
          groups={favoriteGroups}
          onToggle={onToggleFavorite}
          onSave={onSaveStation}
          departureGroups={departureGroups}
          isLoadingDirections={isLoadingDirections}
          idPrefix="station-results"
          onAddGroupAndSave={onAddGroupAndSave}
        />
        <Link
          className="station-change-link"
          href={`/${network.slug}` as Route}
        >
          Mudar estação
        </Link>
      </div>
    </div>
  );
}

function estimatedDataMessage(network: NetworkConfig): string {
  return network.id === "porto"
    ? "O Metro do Porto está a usar horários estimados a partir de dados GTFS."
    : "Sem dados em tempo real. A mostrar estimativas por horário/intervalo.";
}
