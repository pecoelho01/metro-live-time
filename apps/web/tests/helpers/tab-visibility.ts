/** O jsdom não esconde a página, por isso altera-se o valor que a aplicação lê e avisa-se da mudança. */
export function setTabHidden(isHidden: boolean) {
  Object.defineProperty(document, "hidden", { configurable: true, value: isHidden });
  document.dispatchEvent(new Event("visibilitychange"));
}
