interface VisiblePollingOptions {
  refresh: () => Promise<void>;
  intervalMs: number;
  /** Instante (`Date.now()`) em que começou o último pedido, incluindo os que o utilizador fez à mão. */
  getLastRequestAt: () => number;
}

/**
 * Repete `refresh` enquanto a página está visível. Quando volta a ficar visível, atualiza logo se o último pedido
 * começou há mais do que um intervalo. O pedido inicial fica a cargo de quem chama. Devolve a função que para tudo.
 */
export function startVisiblePolling({ refresh, intervalMs, getLastRequestAt }: VisiblePollingOptions) {
  let timer = window.setInterval(refreshIfVisible, intervalMs);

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
