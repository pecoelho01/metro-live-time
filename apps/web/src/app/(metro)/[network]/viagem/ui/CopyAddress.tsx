"use client";

import { useEffect, useState } from "react";

/** Endereço de produção: não depende do host, para não sugerir previews nem o servidor local. */
const MCP_SERVER_URL = "https://metro-live-time.vercel.app/mcp";
const COPIED_FEEDBACK_MS = 2000;

type CopyStatus = "idle" | "copied" | "failed";

export function CopyAddress() {
  const [copyStatus, setCopyStatus] = useState<CopyStatus>("idle");

  useEffect(() => {
    if (copyStatus !== "copied") return;
    const resetTimer = window.setTimeout(() => setCopyStatus("idle"), COPIED_FEEDBACK_MS);
    return () => window.clearTimeout(resetTimer);
  }, [copyStatus]);

  async function copyAddress() {
    try {
      // Sem contexto seguro, `navigator.clipboard` não existe e o acesso também cai no `catch`.
      await navigator.clipboard.writeText(MCP_SERVER_URL);
      setCopyStatus("copied");
    } catch {
      setCopyStatus("failed");
    }
  }

  return (
    <>
      <div className="assistant-address">
        <code>{MCP_SERVER_URL}</code>
        <button type="button" onClick={copyAddress}>
          {copyStatus === "copied" ? "Copiado" : "Copiar"}
        </button>
      </div>
      <div role="status">
        {copyStatus === "copied" ? <span className="assistant-visually-hidden">Endereço copiado</span> : null}
        {copyStatus === "failed" ? <p>Não foi possível copiar. Seleciona o endereço e copia-o.</p> : null}
      </div>
    </>
  );
}
