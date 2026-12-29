"use client";

import { useState } from "react";

// Navegar pelo menu pode falhar por faltar um ficheiro JavaScript. O nome do erro vem do bundler e é igual em todos os browsers.
function isMissingFile(error: Error) {
  return error.name === "ChunkLoadError";
}

// `reset` não volta a pedir o ficheiro em falta; recarregar pede-o de novo ou abre a página guardada em cache.
function reloadPage() {
  window.location.reload();
}

export default function GlobalError({ error, reset }: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const needsReload = isMissingFile(error);
  // Decidido na primeira renderização, para o texto não mudar se a ligação voltar com este ecrã aberto.
  const [isOffline] = useState(() => needsReload && navigator.onLine === false);

  return (
    <main className="network-choice">
      <div className="network-choice__inner">
        <p className="eyebrow">MetroLiveTime</p>
        <h1>{isOffline ? "Sem ligação à internet" : "Não foi possível abrir esta página"}</h1>
        {isOffline && <p>Esta página ainda não está disponível sem ligação.</p>}
        <button className="network-option" type="button" onClick={needsReload ? reloadPage : reset}>
          <strong>Tentar novamente</strong>
        </button>
      </div>
    </main>
  );
}
