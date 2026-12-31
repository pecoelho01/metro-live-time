interface VisiblePollingOptions {
  refresh: () => Promise<void>;
  intervalMs: number;
  /** Instante (`Date.now()`) em que começou o último pedido, incluindo os que o utilizador fez à mão. */
  getLastRequestAt: () => number;
}

/**
 * Repete `refresh` enquanto a página está visível. Quando volta a ficar visível, atualiza logo se o último pedido
 * começou há mais do que um intervalo. O pedido inicial fica a cargo de quem chama e o primeiro intervalo conta a partir
 * dele, mesmo que tenha começado antes desta chamada. Devolve a função que para tudo.
 */
export function startVisiblePolling({ refresh, intervalMs, getLastRequestAt }: VisiblePollingOptions) {
  const timeSinceLastRequest = Date.now() - getLastRequestAt();
  // `clearInterval` também cancela um `setTimeout`: os dois partilham os identificadores.
  let timer = window.setTimeout(startInterval, Math.max(0, intervalMs - timeSinceLastRequest));

  function startInterval() {
    timer = window.setInterval(refreshIfVisible, intervalMs);
    refreshIfVisible();
  }

  function refreshIfVisible() {
    if (!document.hidden) void refresh();
  }

  function refreshOnReturn() {
    if (document.hidden || Date.now() - getLastRequestAt() <= intervalMs) return;

    // Recomeça o intervalo para o próximo pedido não acontecer logo a seguir a este.
    window.clearInterval(timer);
    timer = window.setInterval(refreshIfVisible, intervalMs);
    void refresh();
  }

  document.addEventListener("visibilitychange", refreshOnReturn);
  return () => {
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", refreshOnReturn);
  };
}
