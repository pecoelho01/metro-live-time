"use client";

import { useState } from "react";
import { RefreshButton } from "@/app/ui/RefreshButton";
import { LineNotificationButton } from "@/app/(metro)/[network]/linhas/ui/LineNotificationButton";
import { useNetworkStatus } from "@/app/(metro)/[network]/ui/NetworkStatusProvider";
import {
  formatLineReason,
  formatLineStatus,
  isLineDisrupted,
  type LineStatus,
} from "@/app/(metro)/[network]/lib/status-utils";
import {
  useInterruptionSummary,
  type InterruptionMetrics,
} from "@/app/(metro)/[network]/linhas/hooks/useInterruptionSummary";
import { hasStatusText } from "@/app/lib/metro/line-status";
import type { NetworkConfig } from "@/app/lib/metro/types";

export function LineStatusPage({ network }: { network: NetworkConfig }) {
  const { lines, loading, error, refresh } = useNetworkStatus();
  const {
    summary,
    loading: summaryLoading,
  } = useInterruptionSummary(network);
  // Só a atualização pedida pela pessoa mostra progresso no botão; a automática não o faz piscar.
  const [refreshing, setRefreshing] = useState(false);
  const [expandedLines, setExpandedLines] = useState(() => new Set(network.statusLines));
  const displayedLines = lines.length > 0
    ? lines
    : network.statusLines.map((line) => ({ line, value: "" }));

  async function handleRefresh() {
    setRefreshing(true);
    await refresh();
    setRefreshing(false);
  }

  function toggleLine(line: string) {
    setExpandedLines((currentLines) => {
      const nextLines = new Set(currentLines);

      if (nextLines.has(line)) {
        nextLines.delete(line);
      } else {
        nextLines.add(line);
      }

      return nextLines;
    });
  }

  return (
    <section id="linesView" className="view active">
      <section className="results visible">
        <div className="section-heading section-heading--actions">
          <div>
            <p className="eyebrow">Estado da rede</p>
            <h2>Linhas</h2>
          </div>
          <RefreshButton
            loading={loading || refreshing}
            onRefresh={() => void handleRefresh()}
          />
        </div>

        {/* A região existe sempre, para os leitores de ecrã anunciarem o aviso quando ele aparece. */}
        <div role="status">
          {error ? (
            <p className="notice">
              {lines.length > 0
                ? "Não foi possível atualizar. Este é o último estado conhecido."
                : "Não foi possível consultar o estado atual."}
            </p>
          ) : null}
        </div>

        <div className="line-status">
          {network.dataMode === "estimated"
            ? network.statusLines.map((line) => (
              <EstimatedLineCard
                key={line}
                line={line}
                network={network}
              />
            ))
            : displayedLines.map((lineStatus) => (
              <LiveLineCard
                key={lineStatus.line}
                lineStatus={lineStatus}
                network={network}
                metrics={summary?.lines[lineStatus.line] ?? null}
                loading={loading && lines.length === 0}
                metricsLoading={summaryLoading}
                expanded={expandedLines.has(lineStatus.line)}
                onToggle={toggleLine}
              />
            ))}
        </div>
      </section>
    </section>
  );
}

function EstimatedLineCard({ line, network }: { line: string; network: NetworkConfig }) {
  const lineClass = network.lineClass[line] || "";

  return (
    <article className={`status-card status-card--estimated ${lineClass}`}>
      <LineNotificationButton line={line} />
      <div className="status-top">
        <span className={`selected-line ${lineClass}`} />
        <span className="status-code">Linha {line}</span>
      </div>
      <div className="status-state">
        <span className="status-led" />
        <strong>Estimado</strong>
      </div>
      <span className="status-note">dados GTFS locais</span>
    </article>
  );
}

function LiveLineCard({
  lineStatus,
  network,
  metrics,
  loading,
  metricsLoading,
  expanded,
  onToggle,
}: {
  lineStatus: LineStatus;
  network: NetworkConfig;
  metrics: InterruptionMetrics | null;
  loading: boolean;
  metricsLoading: boolean;
  expanded: boolean;
  onToggle: (line: string) => void;
}) {
  const { line, value } = lineStatus;
  const lineClass = network.lineClass[line] || "";
  const disrupted = isLineDisrupted(value);
  const hasNoData = !loading && !hasStatusText(value);
  const reason = formatLineReason(value);
  const cardClasses = [
    "status-card",
    lineClass,
    disrupted ? "disrupted" : "",
    loading ? "loading" : "",
    hasNoData ? "no-data" : "",
  ].filter(Boolean).join(" ");

  return (
    <article className={cardClasses} aria-busy={loading}>
      <LineNotificationButton line={line} />
      <button
        className="status-card__toggle"
        type="button"
        aria-expanded={expanded}
        disabled={loading}
        onClick={() => onToggle(line)}
      >
        <div className="status-top">
          <span className="status-train-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24">
              <rect x="6" y="3" width="12" height="15" rx="3" />
              <path d="M8.5 7.5h7M8 13h.01M16 13h.01M9 18l-2 3M15 18l2 3" />
            </svg>
          </span>
          <span className="status-code">Linha {line}</span>
          <span className="status-chevron" aria-hidden="true" />
        </div>
        <div className="status-state">
          <span className="status-led" />
          <strong>{loading ? "A consultar…" : formatLineStatus(value)}</strong>
        </div>
        {reason ? <p className="status-detail">{reason}</p> : null}
      </button>

      {expanded ? (
        <InterruptionHistory
          metrics={metrics}
          loading={metricsLoading}
        />
      ) : null}
    </article>
  );
}

function InterruptionHistory({ metrics, loading }: {
  metrics: InterruptionMetrics | null;
  loading: boolean;
}) {
  if (!loading && !metrics) {
    return (
      <div className="status-history">
        <p>Histórico indisponível</p>
      </div>
    );
  }

  return (
    <div className="status-history">
      <InterruptionMetric
        label="24 h"
        value={metrics?.last24Hours ?? null}
      />
      <InterruptionMetric
        label="7 dias"
        value={metrics?.last7Days ?? null}
      />
      <InterruptionMetric
        label="30 dias"
        value={metrics?.last30Days ?? null}
      />
    </div>
  );
}

function InterruptionMetric({ label, value }: { label: string; value: number | null }) {
  return (
    <div>
      <span>{label}</span>
      <strong>{value ?? "—"}</strong>
      <small>{interruptionMetricLabel(value)}</small>
    </div>
  );
}

function interruptionMetricLabel(value: number | null): string {
  if (value === null) {
    return "a consultar";
  }

  return value === 1 ? "interrupção" : "interrupções";
}
