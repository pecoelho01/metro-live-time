"use client";

import dynamic from "next/dynamic";
import { useEffect, useState, type KeyboardEvent } from "react";
import { stationMapQuery } from "@/app/(metro)/[network]/home/lib/station-location";
import type { NetworkConfig, Station } from "@/app/lib/metro/types";

type DetailPanel = "times" | "location" | "accessibility";

const detailPanels: Array<{ name: DetailPanel; label: string }> = [
  { name: "times", label: "Tempos" },
  { name: "location", label: "Localização" },
  { name: "accessibility", label: "Acessibilidade" },
];

const StationAccessibility = dynamic(
  () => import("@/app/(metro)/[network]/home/ui/StationAccessibility")
    .then((module) => module.StationAccessibility),
  {
    loading: () => (
      <div className="station-detail-loading" role="status">
        A preparar a informação de acessibilidade…
      </div>
    ),
  },
);

const StationAccessibilityOverview = dynamic(
  () => import("@/app/(metro)/[network]/home/ui/StationAccessibility")
    .then((module) => module.StationAccessibilityOverview),
  {
    loading: () => (
      <div className="station-detail-loading" role="status">
        A preparar o resumo de acessibilidade…
      </div>
    ),
  },
);

export function StationDetails({ station, network, times }: {
  station: Station;
  network: NetworkConfig;
  times: React.ReactNode;
}) {
  const [activePanel, setActivePanel] = useState<DetailPanel>("times");

  useEffect(() => {
    // Uma nova estação deve abrir sempre no painel principal de tempos.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setActivePanel("times");
  }, [station.code]);

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    // Com modificadores, as setas são atalhos do browser (por exemplo, Alt + ← volta à página anterior).
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;

    const nextPanel = panelForArrowKey(event.key, activePanel);
    if (!nextPanel) return;

    event.preventDefault();
    setActivePanel(nextPanel);
    document.getElementById(`station-tab-${nextPanel}`)?.focus();
  }

  return (
    <div className="station-details">
      <div
        className="station-detail-tabs"
        role="tablist"
        aria-label="Informação da estação"
      >
        {detailPanels.map((panel) => {
          const active = panel.name === activePanel;

          return (
            <button
              id={`station-tab-${panel.name}`}
              className={active ? "active" : ""}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={`station-panel-${panel.name}`}
              tabIndex={active ? 0 : -1}
              key={panel.name}
              onClick={() => setActivePanel(panel.name)}
              onKeyDown={handleTabKeyDown}
            >
              {panel.label}
            </button>
          );
        })}
      </div>

      <div className={`station-detail-layout panel-${activePanel}`}>
        <section
          id={`station-panel-${activePanel}`}
          className="station-detail-primary"
          role="tabpanel"
          aria-labelledby={`station-tab-${activePanel}`}
        >
          {activePanel === "times" ? times : null}
          {activePanel === "location" ? (
            <StationLocation station={station} network={network} />
          ) : null}
          {activePanel === "accessibility" ? (
            <StationAccessibility station={station} network={network} />
          ) : null}
        </section>

        {activePanel === "times" ? (
          <StationQuickFacts
            station={station}
            network={network}
            onSelectPanel={setActivePanel}
          />
        ) : null}
      </div>
    </div>
  );
}

/** Devolve o separador anterior ou seguinte, dando a volta nas pontas, ou `null` se a tecla não for uma seta horizontal. */
function panelForArrowKey(key: string, activePanel: DetailPanel): DetailPanel | null {
  if (key !== "ArrowLeft" && key !== "ArrowRight") return null;

  const activeIndex = detailPanels.findIndex((panel) => panel.name === activePanel);
  const step = key === "ArrowRight" ? 1 : -1;
  return detailPanels[(activeIndex + step + detailPanels.length) % detailPanels.length].name;
}

function StationQuickFacts({ station, network, onSelectPanel }: {
  station: Station;
  network: NetworkConfig;
  onSelectPanel: (panel: DetailPanel) => void;
}) {
  return (
    <aside className="station-quick-facts" aria-label="Resumo da estação">
      <section className="station-quick-fact station-quick-fact--shortcut station-accessibility-shortcut">
        <span
          className="station-quick-fact-shortcut__icon"
          aria-hidden="true"
        >
          ♿︎
        </span>
        <div className="station-quick-fact-shortcut__content">
          <p className="eyebrow">Acessibilidade</p>
          <StationAccessibilityOverview station={station} network={network} />
        </div>
        <span
          className="station-quick-fact-shortcut__chevron"
          aria-hidden="true"
        >
          →
        </span>
        <button
          className="station-quick-fact-shortcut__action"
          type="button"
          aria-label="Ver detalhes de acessibilidade"
          onClick={() => onSelectPanel("accessibility")}
        />
      </section>

      <section className="station-quick-fact station-quick-fact--shortcut station-location-shortcut">
        <span
          className="station-quick-fact-shortcut__icon"
          aria-hidden="true"
        >
          ⌖
        </span>
        <div className="station-quick-fact-shortcut__content">
          <p className="eyebrow">Localização</p>
          <strong className="station-location-shortcut__name">
            {station.name}
          </strong>
          <p className="station-location-shortcut__description">
            Ver mapa e direções
          </p>
        </div>
        <span
          className="station-quick-fact-shortcut__chevron"
          aria-hidden="true"
        >
          →
        </span>
        <button
          className="station-quick-fact-shortcut__action"
          type="button"
          aria-label={`Ver localização de ${station.name}`}
          onClick={() => onSelectPanel("location")}
        />
      </section>
    </aside>
  );
}

function StationLocation({ station, network }: { station: Station; network: NetworkConfig }) {
  const mapQuery = stationMapQuery(station, network);

  return (
    <div className="station-location">
      <iframe
        className="location-map"
        title={`Mapa da estação ${station.name}`}
        loading="lazy"
        referrerPolicy="no-referrer-when-downgrade"
        src={`https://www.google.com/maps?q=${mapQuery}&output=embed`}
      />
      <a
        className="maps-link"
        href={`https://www.google.com/maps/search/?api=1&query=${mapQuery}`}
        target="_blank"
        rel="noreferrer"
      >
        Abrir no Google Maps
      </a>
    </div>
  );
}
