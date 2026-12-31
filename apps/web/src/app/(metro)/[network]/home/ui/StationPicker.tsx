"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { DeparturesViewState } from "@/app/(metro)/[network]/home/lib/types";
import { getLineDisruptionDescription } from "@/app/(metro)/[network]/home/lib/line-disruptions";
import type { LineStatus } from "@/app/(metro)/[network]/lib/status-utils";
import type { NetworkConfig, Station } from "@/app/lib/metro/types";
import type { FavoriteGroup } from "@/app/(metro)/[network]/home/lib/favorite-groups";
import type { FavoriteDepartureState } from "@/app/(metro)/[network]/home/hooks/useFavoriteDepartures";
import type {
  FavoriteGroupAppearance,
  FavoriteGroupDirection,
} from "@/app/(metro)/[network]/home/hooks/useFavoriteGroups";
import { MiniWaitingTrack, WaitingMessage } from "@/app/(metro)/[network]/home/ui/WaitingTrain";
import { FavoriteGroupDialog } from "@/app/(metro)/[network]/home/ui/FavoriteGroupDialog";
import { FavoriteGroupBadge, PencilIcon } from "@/app/(metro)/[network]/home/ui/FavoriteGroupIcon";
import {
  formatWait,
  waitColorClass,
  type DepartureGroup,
} from "@/app/(metro)/[network]/lib/departures";

// Recebe o foco quando o grupo que estava a ser editado deixa de existir.
const FAVORITES_TITLE_ID = "favorites-title";
// Recebe o foco quando a secção dos favoritos desaparece com o grupo.
const STATION_SEARCH_ID = "station-search";

export function StationPicker({
  network,
  selectedStation,
  search,
  suggestions,
  locationMessage,
  departures,
  lineDisruptions,
  favoriteStations,
  favoriteGroups,
  favoriteDepartures,
  storageError,
  isFavorite,
  onSearchChange,
  onSearchSubmit,
  onSelectCode,
  onSelectStation,
  onFindNearest,
  onToggleFavorite,
  onAddGroup,
  onAddGroupAndSave,
  onSaveStation,
  onRenameGroup,
  onRemoveGroup,
  onUpdateGroupAppearance,
  onMoveGroup,
  onToggleGroupStation,
}: {
  network: NetworkConfig;
  selectedStation: Station | null;
  search: string;
  suggestions: Station[];
  locationMessage: string;
  departures: DeparturesViewState;
  lineDisruptions: LineStatus[];
  favoriteStations: Station[];
  favoriteGroups: FavoriteGroup[];
  favoriteDepartures: Record<string, FavoriteDepartureState>;
  storageError: boolean;
  isFavorite: (station: Station) => boolean;
  onSearchChange: (value: string) => void;
  onSearchSubmit: (value: string) => void;
  onSelectCode: (code: string) => void;
  onSelectStation: (station: Station) => void;
  onFindNearest: () => void;
  onToggleFavorite: (station: Station) => void;
  onAddGroup: (name: string, station?: Station) => string | null;
  onAddGroupAndSave: (name: string, station: Station, direction?: string) => string | null;
  onSaveStation: (station: Station, groupId: string, direction?: string) => void;
  onRenameGroup: (groupId: string, name: string) => void;
  onRemoveGroup: (groupId: string) => void;
  onUpdateGroupAppearance: (groupId: string, appearance: FavoriteGroupAppearance) => void;
  onMoveGroup: (groupId: string, direction: FavoriteGroupDirection) => void;
  onToggleGroupStation: (groupId: string, station: Station) => void;
}) {
  function handleSearchKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") {
      event.preventDefault();
      onSearchSubmit(event.currentTarget.value);
    }
  }

  return (
    <div className="picker">
      <StationHeader network={network} departures={departures} />

      <LineDisruptionWarning
        network={network}
        disruptions={lineDisruptions}
      />

      <div className="station-picker">
        <label htmlFor={STATION_SEARCH_ID}>Estação</label>
        <input
          id={STATION_SEARCH_ID}
          type="search"
          value={search}
          placeholder="Pesquisar ou escolher estação"
          autoComplete="off"
          onChange={(event) => onSearchChange(event.target.value)}
          onKeyDown={handleSearchKeyDown}
        />
        {suggestions.length > 0 ? (
          <ul id="station-suggestions" className="station-suggestions">
            {suggestions.map((station) => (
              <li key={station.code}>
                <button
                  type="button"
                  onClick={() => onSelectStation(station)}
                >
                  <span>{station.name}</span>
                  <span>{station.code}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <select
          aria-label="Escolher estação"
          value={selectedStation?.code || ""}
          onChange={(event) => onSelectCode(event.target.value)}
        >
          <option value="">Escolher estação</option>
          {network.stations.map((station) => (
            <option key={station.code} value={station.code}>
              {station.name}
            </option>
          ))}
        </select>
      </div>

      <button
        className="nearest-button"
        type="button"
        onClick={onFindNearest}
      >
        {locationMessage}
      </button>

      <FavoritesCard
        network={network}
        selectedStation={selectedStation}
        favoriteStations={favoriteStations}
        isFavorite={isFavorite}
        onSelect={onSelectStation}
        onToggle={onToggleFavorite}
        groups={favoriteGroups}
        departureStates={favoriteDepartures}
        selectedDepartureGroups={departures.groups}
        isLoadingDirections={areDirectionsLoading(departures)}
        storageError={storageError}
        onAddGroup={onAddGroup}
        onAddGroupAndSave={onAddGroupAndSave}
        onSaveStation={onSaveStation}
        onRenameGroup={onRenameGroup}
        onRemoveGroup={onRemoveGroup}
        onUpdateGroupAppearance={onUpdateGroupAppearance}
        onMoveGroup={onMoveGroup}
        onToggleGroupStation={onToggleGroupStation}
      />
    </div>
  );
}

export function LineDisruptionWarning({ network, disruptions }: {
  network: NetworkConfig;
  disruptions: LineStatus[];
}) {
  if (disruptions.length === 0) {
    return null;
  }

  return (
    <aside className="line-disruption-warning" role="status">
      <div className="line-disruption-warning__heading">
        <span className="line-disruption-warning__icon" aria-hidden="true">!</span>
        <div>
          <p className="eyebrow">Aviso de circulação</p>
          <h2>Há perturbações na rede</h2>
        </div>
      </div>
      <ul className="line-disruption-warning__lines">
        {disruptions.map(({ line, value }) => (
          <li key={line}>
            <span className={`selected-line ${network.lineClass[line] || ""}`} />
            <span>
              <strong>Linha {line}</strong>
              <span>{getLineDisruptionDescription(value)}</span>
            </span>
          </li>
        ))}
      </ul>
    </aside>
  );
}

function StationHeader({ network, departures }: {
  network: NetworkConfig;
  departures: DeparturesViewState;
}) {
  const statusLabel = departureStatusLabel(departures);
  const dotClasses = [
    "dot",
    departures.updatedAt ? "ok" : "",
    departures.estimatedFallback ? "estimated" : "",
  ].filter(Boolean).join(" ");

  return (
    <div className="topbar">
      <div>
        <p className="eyebrow">{network.label}</p>
        <h1>Próximos metros</h1>
      </div>
      <div className="top-actions">
        {statusLabel ? (
          <div className="refresh">
            <span className={dotClasses} />
            <span>{statusLabel}</span>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function FavoritesCard({
  network,
  selectedStation,
  favoriteStations,
  isFavorite,
  onSelect,
  onToggle,
  groups,
  departureStates,
  selectedDepartureGroups,
  isLoadingDirections,
  storageError,
  onAddGroup,
  onAddGroupAndSave,
  onSaveStation,
  onRenameGroup,
  onRemoveGroup,
  onUpdateGroupAppearance,
  onMoveGroup,
  onToggleGroupStation,
}: {
  network: NetworkConfig;
  selectedStation: Station | null;
  favoriteStations: Station[];
  isFavorite: (station: Station) => boolean;
  onSelect: (station: Station) => void;
  onToggle: (station: Station) => void;
  groups: FavoriteGroup[];
  departureStates: Record<string, FavoriteDepartureState>;
  selectedDepartureGroups: DepartureGroup[];
  isLoadingDirections: boolean;
  storageError: boolean;
  onAddGroup: (name: string, station?: Station) => string | null;
  onAddGroupAndSave: (name: string, station: Station, direction?: string) => string | null;
  onSaveStation: (station: Station, groupId: string, direction?: string) => void;
  onRenameGroup: (groupId: string, name: string) => void;
  onRemoveGroup: (groupId: string) => void;
  onUpdateGroupAppearance: (groupId: string, appearance: FavoriteGroupAppearance) => void;
  onMoveGroup: (groupId: string, direction: FavoriteGroupDirection) => void;
  onToggleGroupStation: (groupId: string, station: Station) => void;
}) {
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const isHidden = !selectedStation && favoriteStations.length === 0;
  const editingGroup = groups.find((group) => group.id === editingGroupId);

  // Um grupo eliminado noutro separador fecha o diálogo, que não volta a abrir se o grupo reaparecer.
  if (editingGroupId && (isHidden || !editingGroup)) setEditingGroupId(null);

  if (isHidden) {
    return null;
  }

  const selectedIsFavorite = selectedStation
    ? isFavorite(selectedStation)
    : false;
  const isWaitingForTimes = network.dataMode === "live"
    && favoriteStations.some((station) => departureStates[station.code]?.loading);

  function handleCreateGroup(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const groupNameInput = event.currentTarget.elements.namedItem("group-name");
    if (groupNameInput instanceof HTMLInputElement) {
      onAddGroup(groupNameInput.value);
      groupNameInput.value = "";
    }
  }

  return (
    <section className="favorites-card">
      <div className="favorites-heading">
        <span id={FAVORITES_TITLE_ID} tabIndex={-1}>Favoritos</span>
        {/* Um só texto para todos os favoritos à espera. */}
        {isWaitingForTimes ? <p className="favorites-waiting" role="status"><WaitingMessage /></p> : null}
        {selectedStation ? (
          <SaveStationMenu
            key={`favorites-${selectedStation.code}`}
            station={selectedStation}
            isFavorite={selectedIsFavorite}
            groups={groups}
            onToggle={onToggle}
            onSave={onSaveStation}
            departureGroups={selectedDepartureGroups}
            isLoadingDirections={isLoadingDirections}
            idPrefix="favorites-card"
            onAddGroupAndSave={onAddGroupAndSave}
          />
        ) : null}
      </div>
      {storageError ? (
        <p className="favorite-storage-warning" role="status">
          Não foi possível guardar os favoritos neste browser.
        </p>
      ) : null}
      {groups.map((group) => (
        <FavoriteGroupCard
          key={group.id}
          group={group}
          network={network}
          selectedStation={selectedStation}
          departureStates={departureStates}
          onSelect={onSelect}
          onEdit={setEditingGroupId}
          onToggleStation={onToggleGroupStation}
        />
      ))}
      <form className="favorite-group-form" onSubmit={handleCreateGroup}>
        <input name="group-name" placeholder="Novo grupo" aria-label="Nome do novo grupo" />
        <button type="submit">Criar grupo</button>
      </form>
      {editingGroup ? (
        // Fora de `.favorite-group`, que tem `container-type` e seria a referência de elementos fixos.
        <FavoriteGroupDialog
          key={editingGroup.id}
          group={editingGroup}
          position={groups.indexOf(editingGroup) + 1}
          groupCount={groups.length}
          openerId={editButtonId(editingGroup.id)}
          sectionTitleId={FAVORITES_TITLE_ID}
          pageFocusId={STATION_SEARCH_ID}
          onClose={() => setEditingGroupId(null)}
          onRename={onRenameGroup}
          onAppearanceChange={onUpdateGroupAppearance}
          onMove={onMoveGroup}
          onRemove={onRemoveGroup}
        />
      ) : null}
    </section>
  );
}

interface FavoriteDirectionSummary {
  destination: string;
  line: string;
  directionKey: string;
  wait: string;
  waitColor: string;
}

const MAXIMUM_FAVORITE_DIRECTIONS = 3;

function FavoriteGroupCard({
  group,
  network,
  selectedStation,
  departureStates,
  onSelect,
  onEdit,
  onToggleStation,
}: {
  group: FavoriteGroup;
  network: NetworkConfig;
  selectedStation: Station | null;
  departureStates: Record<string, FavoriteDepartureState>;
  onSelect: (station: Station) => void;
  onEdit: (id: string) => void;
  onToggleStation: (id: string, station: Station) => void;
}) {
  const stations = group.stationCodes.flatMap((code) => {
    const station = network.stations.find((candidate) => candidate.code === code);
    return station ? [station] : [];
  });

  return (
    <div className="favorite-group">
      <div className="favorite-group__heading">
        <FavoriteGroupBadge icon={group.icon} color={group.color} />
        <strong>{group.name}</strong>
        <button
          className="favorite-group__edit"
          id={editButtonId(group.id)}
          type="button"
          aria-label={`Editar grupo ${group.name}`}
          onClick={() => onEdit(group.id)}
        >
          <PencilIcon />
        </button>
      </div>
      <div className="favorites-list">
        {stations.map((station) => (
          <FavoriteStationRow
            key={station.code}
            station={station}
            network={network}
            departureState={departureStates[station.code]}
            savedDirectionKey={group.stationDirections?.[station.code]}
            isSelected={selectedStation?.code === station.code}
            onSelect={onSelect}
            onRemove={() => onToggleStation(group.id, station)}
          />
        ))}
      </div>
    </div>
  );
}

function editButtonId(groupId: string): string {
  return `favorite-group-edit-${groupId}`;
}

function FavoriteStationRow({
  station,
  network,
  departureState,
  savedDirectionKey,
  isSelected,
  onSelect,
  onRemove,
}: {
  station: Station;
  network: NetworkConfig;
  departureState: FavoriteDepartureState | undefined;
  savedDirectionKey: string | undefined;
  isSelected: boolean;
  onSelect: (station: Station) => void;
  onRemove: () => void;
}) {
  return (
    <div className="favorite-station-row">
      <button
        className={`favorite-item${isSelected ? " active" : ""}`}
        type="button"
        onClick={() => onSelect(station)}
      >
        <span className="favorite-item__name">{station.name}</span>
      </button>
      <FavoriteStationTimes
        station={station}
        network={network}
        departureState={departureState}
        savedDirectionKey={savedDirectionKey}
      />
      <button
        className="favorite-remove-station"
        type="button"
        aria-label={`Remover ${station.name} do grupo`}
        onClick={onRemove}
      >
        ×
      </button>
    </div>
  );
}

function FavoriteStationTimes({ station, network, departureState, savedDirectionKey }: {
  station: Station;
  network: NetworkConfig;
  departureState: FavoriteDepartureState | undefined;
  savedDirectionKey: string | undefined;
}) {
  // Sem sentido guardado, o favorito mostra todos os sentidos da estação.
  const visibleGroups = (departureState?.groups ?? [])
    .filter((departureGroup) => !savedDirectionKey || departureGroup.directionKey === savedDirectionKey)
    .slice(0, MAXIMUM_FAVORITE_DIRECTIONS);

  if (departureState?.isClosed) {
    return (
      <span className="favorite-times">
        <span className="favorite-times__values">Metro encerrado</span>
      </span>
    );
  }

  // No Porto as estimativas são imediatas, por isso não há espera.
  if (departureState?.loading && network.dataMode === "live") {
    // Linha do sentido guardado ou, sem ele, a primeira da estação. A chave do sentido começa pelo nome da linha.
    const line = station.lines.find((candidate) => savedDirectionKey?.startsWith(`${candidate} `)) ?? station.lines[0];
    return <FavoriteWaitingTimes lineClass={network.lineClass[line] || ""} />;
  }

  if (visibleGroups.length === 0) {
    return (
      <FavoriteTimes isEstimated={departureState?.estimatedFallback ?? false}>
        Sem tempos
      </FavoriteTimes>
    );
  }

  function renderSection(source: DepartureGroup["source"]) {
    const sectionGroups = visibleGroups.filter((departureGroup) => departureGroup.source === source);
    if (sectionGroups.length === 0) return null;

    return (
      <FavoriteTimes isEstimated={source === "estimated"}>
        {sectionGroups.map(summarizeDirection).map((direction) => (
          <FavoriteDirectionTime
            direction={direction}
            lineClass={network.lineClass[direction.line] || ""}
            key={direction.directionKey}
          />
        ))}
      </FavoriteTimes>
    );
  }

  return (
    <span className="favorite-times-sections">
      {renderSection("live")}
      {renderSection("estimated")}
    </span>
  );
}

/** Comboio pequeno no lugar dos tempos. Sem rótulo: ainda não se sabe se serão reais ou estimados. */
function FavoriteWaitingTimes({ lineClass }: { lineClass: string }) {
  return (
    <span className="favorite-times favorite-times--waiting" aria-hidden="true">
      <span className="favorite-times__label">&nbsp;</span>
      <span className="favorite-times__values">
        {/* O destino e o tempo têm alturas de linha diferentes: com os dois, a altura é a final em qualquer fonte. */}
        <span className={`favorite-direction-time line-${lineClass}`}>
          <span className="favorite-direction-time__destination">&nbsp;</span>
          <strong>&nbsp;</strong>
        </span>
      </span>
      <MiniWaitingTrack lineClass={lineClass} />
    </span>
  );
}

function FavoriteTimes({ isEstimated, children }: { isEstimated: boolean; children: ReactNode }) {
  return (
    <span
      className={`favorite-times${isEstimated ? " estimated" : ""}`}
      aria-label={isEstimated ? "Tempos estimados" : "Tempos em tempo real"}
    >
      <span className="favorite-times__label">{isEstimated ? "Estimado" : "Tempo real"}</span>
      <span className="favorite-times__values">{children}</span>
    </span>
  );
}

function summarizeDirection(departureGroup: DepartureGroup): FavoriteDirectionSummary {
  const firstDeparture = departureGroup.trains[0];
  return {
    destination: departureGroup.destination,
    line: departureGroup.line,
    directionKey: departureGroup.directionKey,
    wait: firstDeparture ? formatWait(firstDeparture) : "–",
    waitColor: firstDeparture ? waitColorClass(firstDeparture) : "",
  };
}

function FavoriteDirectionTime({ direction, lineClass }: {
  direction: FavoriteDirectionSummary;
  lineClass: string;
}) {
  return (
    <span className={`favorite-direction-time${lineClass ? ` line-${lineClass}` : ""}`}>
      <span className={`favorite-direction-time__line ${lineClass}`} aria-hidden="true" />
      <span className="favorite-direction-time__destination">{direction.destination}</span>
      <strong className={direction.waitColor}>{direction.wait}</strong>
    </span>
  );
}

function DirectionSelect({ id, value, departureGroups, isLoading, onChange }: {
  id: string;
  value: string;
  departureGroups: DepartureGroup[];
  isLoading: boolean;
  onChange: (directionKey: string) => void;
}) {
  const emptyLabel = isLoading ? "A carregar sentidos…" : "Sentido indisponível";

  return (
    <select
      className="favorite-save-select"
      id={id}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      {departureGroups.length > 0 ? departureGroups.map((departureGroup) => (
        <option value={departureGroup.directionKey} key={departureGroup.directionKey}>
          {departureGroup.line} · {departureGroup.destination}
        </option>
      )) : <option value="">{emptyLabel}</option>}
    </select>
  );
}

export function SaveStationMenu({
  station,
  isFavorite,
  groups,
  onToggle,
  onSave,
  departureGroups,
  isLoadingDirections,
  idPrefix,
  onAddGroupAndSave,
}: {
  station: Station;
  isFavorite: boolean;
  groups: FavoriteGroup[];
  onToggle: (station: Station) => void;
  onSave: (station: Station, groupId: string, direction?: string) => void;
  departureGroups: DepartureGroup[];
  isLoadingDirections: boolean;
  idPrefix: string;
  onAddGroupAndSave: (name: string, station: Station, direction?: string) => string | null;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [selectedGroupId, setSelectedGroupId] = useState("");
  const [selectedDirectionKey, setSelectedDirectionKey] = useState("");
  const [newGroupName, setNewGroupName] = useState("");
  // O grupo escolhido pode ter sido eliminado noutro separador com o pop-up aberto.
  const selectedGroup = groups.find((group) => group.id === selectedGroupId);
  const savedDirectionKey = selectedGroup?.stationDirections?.[station.code];
  // Sem escolha do utilizador, propõe o sentido já guardado no grupo, para guardar outra vez não o trocar.
  const proposedDirection = departureGroups.find((group) => group.directionKey === savedDirectionKey) ?? departureGroups[0];
  const selectedDirection = selectedDirectionKey || proposedDirection?.directionKey || "";
  const directionId = `${idPrefix}-direction-choice`;
  const groupSelectId = `${idPrefix}-group-choice`;
  const triggerRef = useRef<HTMLButtonElement>(null);

  // Ao fechar, seja como for, o elemento com foco sai da página; o foco volta ao botão que abriu o pop-up.
  useEffect(() => {
    if (!isOpen) return;

    const trigger = triggerRef.current;
    return () => trigger?.focus();
  }, [isOpen]);

  // No documento, porque o foco pode estar fora do pop-up (no Safari, clicar num botão não lhe dá foco).
  useEffect(() => {
    if (!isOpen) return;

    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") setIsOpen(false);
    }

    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [isOpen]);

  function removeFavorite() {
    onToggle(station);
    setIsOpen(false);
  }

  function saveInSelectedGroup() {
    onSave(station, selectedGroupId, selectedDirection);
    setIsOpen(false);
  }

  function handleCreateGroup(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const createdGroupId = onAddGroupAndSave(newGroupName, station, selectedDirection);
    if (createdGroupId) {
      setNewGroupName("");
      setIsOpen(false);
    }
  }

  return (
    <div className="favorite-save-menu">
      <button
        ref={triggerRef}
        className={isFavorite ? "favorite-toggle active" : "station-favorite-toggle"}
        type="button"
        aria-label={isFavorite ? "Abrir opções do favorito" : "Guardar estação"}
        aria-expanded={isOpen}
        onClick={() => setIsOpen(!isOpen)}
      >
        <span aria-hidden="true">{isFavorite ? "★" : "☆"}</span>{isFavorite ? null : " Guardar"}
      </button>
      {isOpen ? (
        <div
          className="favorite-save-popup"
          role="dialog"
          aria-label={isFavorite ? "Opções do favorito" : "Guardar estação"}
        >
          <div className="favorite-save-popup__header">
            <strong>{isFavorite ? "Estação guardada" : "Guardar estação"}</strong>
            <button
              className="favorite-save-close"
              type="button"
              aria-label="Fechar pop-up"
              onClick={() => setIsOpen(false)}
            >
              ×
            </button>
          </div>
          {isFavorite ? (
            <button type="button" onClick={removeFavorite}>Remover dos favoritos</button>
          ) : null}
          <label className="favorite-save-label" htmlFor={directionId}>Sentido</label>
          <DirectionSelect
            id={directionId}
            value={selectedDirection}
            departureGroups={departureGroups}
            isLoading={isLoadingDirections}
            onChange={setSelectedDirectionKey}
          />
          {groups.length > 0 ? (
            <div className="favorite-save-group-choice">
              <label className="favorite-save-label" htmlFor={groupSelectId}>Guardar num grupo</label>
              <select
                className="favorite-save-select"
                id={groupSelectId}
                value={selectedGroupId}
                onChange={(event) => setSelectedGroupId(event.target.value)}
              >
                <option value="">Escolher grupo</option>
                {groups.map((group) => <option value={group.id} key={group.id}>{group.name}</option>)}
              </select>
              <button
                type="button"
                disabled={isLoadingDirections || !selectedGroup}
                onClick={saveInSelectedGroup}
              >
                Guardar no grupo
              </button>
            </div>
          ) : null}
          <form onSubmit={handleCreateGroup}>
            <input
              name="new-group"
              value={newGroupName}
              onChange={(event) => setNewGroupName(event.target.value)}
              placeholder="Novo grupo"
              aria-label="Nome do novo grupo"
            />
            <button type="submit" disabled={isLoadingDirections}>Criar e guardar</button>
          </form>
        </div>
      ) : null}
    </div>
  );
}

/** Só o primeiro carregamento: `loading` volta a ser verdadeiro em cada atualização. */
export function areDirectionsLoading(departures: DeparturesViewState): boolean {
  return departures.loading && !departures.updatedAt;
}

function departureStatusLabel(departures: DeparturesViewState): string | null {
  if (areDirectionsLoading(departures)) {
    return "A iniciar";
  }
  if (departures.estimatedFallback) {
    return "A mostrar estimativas";
  }
  if (departures.updatedAt) {
    const time = departures.updatedAt.toLocaleTimeString("pt-PT", {
      hour: "2-digit",
      minute: "2-digit",
    });
    return `Atualizado ${time}`;
  }

  return null;
}
