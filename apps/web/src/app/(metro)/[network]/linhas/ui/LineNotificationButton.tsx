"use client";

import { useState } from "react";
import { useWebPush } from "@/app/(metro)/[network]/ui/WebPushProvider";

export function LineNotificationButton({ line }: { line: string }) {
  const {
    available,
    busy,
    enabled,
    isLineSelected,
    toggleLine,
  } = useWebPush();
  // O erro do contexto é partilhado com as Definições: aqui só interessa a última tentativa neste sino.
  const [hasFailedToSave, setHasFailedToSave] = useState(false);
  const selected = isLineSelected(line);
  const disabled = busy || !available || !enabled;
  const action = selected ? "Desativar" : "Ativar";
  const label = disabled
    ? `Ativa as notificações nas Definições para receber alertas da Linha ${line}`
    : `${action} alertas da Linha ${line}`;

  async function handleToggle() {
    setHasFailedToSave(false);
    const isSaved = await toggleLine(line);
    setHasFailedToSave(!isSaved);
  }

  return (
    <>
      <button
        className={`line-notification-button${selected ? " selected" : ""}`}
        type="button"
        aria-label={label}
        aria-pressed={selected}
        title={label}
        disabled={disabled}
        onClick={() => void handleToggle()}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
          <path d="M10 21h4" />
        </svg>
      </button>
      {/* A região existe antes da falha, para os leitores de ecrã anunciarem o aviso quando ele aparece. */}
      {available ? (
        <div className="line-notification-status" role="status">
          {hasFailedToSave ? (
            <p className="notice">Não foi possível guardar a alteração dos alertas da Linha {line}.</p>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
