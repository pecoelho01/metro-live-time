"use client";

import type { Route } from "next";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { useWebPush } from "@/app/(metro)/[network]/ui/WebPushProvider";
import type { NetworkConfig } from "@/app/lib/metro/types";

/**
 * Avisa que as notificações deixaram de funcionar sem a pessoa as ter desativado. Não aparece nas Definições,
 * onde o cartão das notificações já mostra o motivo e o botão para as ativar.
 */
export function WebPushLossNotice({ network }: { network: NetworkConfig }) {
  const { available, busy, dismissLoss, error, hasPendingLoss, permission, setEnabled } = useWebPush();
  const [hasTriedToReactivate, setHasTriedToReactivate] = useState(false);
  const settingsHref = `/${network.slug}/definicoes`;
  const isSettingsPage = usePathname() === settingsHref;
  const isVisible = hasPendingLoss && !isSettingsPage;
  const isBlocked = permission === "denied";
  const canReactivate = available && !isBlocked;

  function reactivate() {
    if (busy) return;
    setHasTriedToReactivate(true);
    void setEnabled(true);
  }

  function dismiss() {
    if (busy) return;
    dismissLoss();
  }

  return (
    <div className={isVisible ? "notice push-loss-notice" : "push-loss-notice--idle"}>
      {/* A região existe sempre, para os leitores de ecrã anunciarem o aviso quando ele aparece. */}
      <div role="status" aria-atomic="false">
        {isVisible ? (
          <>
            <p className="push-loss-notice__title">Deixaste de receber avisos de perturbações.</p>
            <p>As notificações foram desativadas neste dispositivo.</p>
            {isBlocked ? <p>Volta a autorizá-las nas definições do browser.</p> : null}
            {canReactivate && hasTriedToReactivate && error ? <p>{error}</p> : null}
          </>
        ) : null}
      </div>
      {isVisible ? (
        // `aria-disabled` em vez de `disabled`, para o botão não perder o foco enquanto o pedido decorre.
        <div className="push-loss-notice__actions">
          {canReactivate ? (
            <button className="push-loss-notice__primary" type="button" aria-disabled={busy} onClick={reactivate}>
              {busy ? "A reativar…" : "Reativar"}
            </button>
          ) : (
            <Link className="push-loss-notice__primary" href={settingsHref as Route}>Ver Definições</Link>
          )}
          <button className="push-loss-notice__secondary" type="button" aria-disabled={busy} onClick={dismiss}>
            Dispensar
          </button>
        </div>
      ) : null}
    </div>
  );
}
