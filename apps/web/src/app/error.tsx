"use client";

import { useState } from "react";

// Sem ligação, navegar pelo menu pode falhar por faltar um ficheiro JavaScript que ainda não está em cache.
function isMissingFileOffline(error: Error) {
  return error.name === "ChunkLoadError" && navigator.onLine === false;
}

// `reset` não volta a pedir o ficheiro em falta; recarregar pede-o de novo ou abre a página guardada em cache.
function reloadPage() {
  window.location.reload();
}

export default function GlobalError({ error, reset }: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  // Decidido na primeira renderização, para o texto não mudar se a ligação voltar com este ecrã aberto.
  const [isOffline] = useState(() => isMissingFileOffline(error));

  return (
    <main className="network-choice">
      <div className="network-choice__inner">
        <p className="eyebrow">MetroLiveTime</p>
        <h1>{isOffline ? "Sem ligação à internet" : "Não foi possível abrir esta página"}</h1>
        {isOffline && <p>Esta página ainda não está disponível sem ligação.</p>}
        <button className="network-option" type="button" onClick={isOffline ? reloadPage : reset}>
          <strong>Tentar novamente</strong>
        </button>
      </div>
    </main>
  );
}
