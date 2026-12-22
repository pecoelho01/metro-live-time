"use client";

import { permissionLabel } from "@/app/(metro)/[network]/lib/web-push";
import { useWebPush } from "@/app/(metro)/[network]/ui/WebPushProvider";
import type { NetworkConfig } from "@/app/lib/metro/types";

export function NotificationSettings({ network }: { network: NetworkConfig }) {
  const {
    available,
    busy,
    enabled,
    error,
    hasPreferences,
    isLineSelected,
    permission,
    removeSubscription,
    requiresHomeScreenInstallation,
    selectedLines,
    setEnabled,
    toggleLine,
  } = useWebPush();

  return (
    <section className="settings-card" aria-labelledby="notifications-title" aria-busy={busy}>
      <div className="settings-card__heading">
        <div>
          <p className="eyebrow">Alertas por linha</p>
          <h2 id="notifications-title">Notificações</h2>
        </div>
        <button
          className={`settings-switch${enabled ? " active" : ""}`}
          type="button"
          role="switch"
          aria-checked={enabled}
          disabled={busy || !available}
          onClick={() => void setEnabled(!enabled)}
        >
          <span aria-hidden="true" />
          {enabled ? "Ativas" : "Desativadas"}
        </button>
      </div>

      <p className="settings-description">
        Recebe um aviso quando começa um problema numa linha selecionada e
        quando a circulação regressa ao normal, mesmo com o site fechado.
      </p>

      <dl className="settings-status">
        <div>
          <dt>Permissão do browser</dt>
          <dd>{busy ? "A verificar…" : permissionLabel(permission)}</dd>
        </div>
        <div>
          <dt>Linhas selecionadas</dt>
          <dd>{selectedLines.length} de {network.statusLines.length}</dd>
        </div>
      </dl>

      {network.dataMode !== "live" ? (
        <p className="settings-message">
          Os alertas de estado ainda não estão disponíveis no Metro do Porto,
          porque esta rede não fornece estado de circulação em tempo real.
        </p>
      ) : null}

      {!busy && requiresHomeScreenInstallation ? (
        <p className="settings-message">
          No iPhone e iPad, adiciona primeiro o MetroLiveTime ao ecrã principal
          através do menu Partilhar e abre a aplicação instalada para ativar notificações.
        </p>
      ) : null}

      {!busy && !available && network.dataMode === "live" && !requiresHomeScreenInstallation ? (
        <p className="settings-message">
          Este browser não suporta Web Push neste contexto. Usa um browser moderno
          numa ligação HTTPS para receber alertas.
        </p>
      ) : null}

      {!busy && permission === "denied" ? (
        <p className="settings-message settings-message--warning">
          A permissão está bloqueada. Abre as definições do site no browser,
          autoriza Notificações e volta a esta página.
        </p>
      ) : null}

      {error ? <p className="settings-error" role="alert">{error}</p> : null}
      {busy ? <p className="settings-loading" role="status">A atualizar…</p> : null}

      <fieldset className="settings-lines" disabled={busy || !enabled || !available}>
        <legend>Escolher linhas</legend>
        <p>
          {enabled
            ? "Seleciona as linhas das quais queres receber avisos."
            : "Ativa primeiro as notificações para escolher linhas."}
        </p>
        <div>
          {network.statusLines.map((line) => {
            const selected = isLineSelected(line);
            return (
              <button
                key={line}
                className={`settings-line${selected ? " selected" : ""}`}
                type="button"
                aria-pressed={selected}
                onClick={() => void toggleLine(line)}
              >
                <span className={network.lineClass[line] || ""} aria-hidden="true" />
                Linha {line}
                <strong>{selected ? "Ativa" : "Inativa"}</strong>
              </button>
            );
          })}
        </div>
      </fieldset>

      {hasPreferences ? (
        <div className="settings-danger">
          <button
            type="button"
            disabled={busy}
            onClick={() => void removeSubscription()}
          >
            Remover subscrição deste browser
          </button>
          <p>Remove a subscrição do browser, o identificador anónimo e todas as linhas guardadas.</p>
        </div>
      ) : null}
    </section>
  );
}
