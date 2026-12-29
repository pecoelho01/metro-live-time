import type { KeyboardEvent } from "react";

/** Separador anterior ou seguinte, dando a volta nas pontas, ou `null` se a tecla não for uma seta horizontal simples. */
export function tabForArrowKey<Tab extends string>(event: KeyboardEvent, tabs: readonly Tab[], activeTab: Tab): Tab | null {
  // Com modificadores, as setas são atalhos do browser (por exemplo, Alt + ← volta à página anterior).
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return null;
  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return null;

  const step = event.key === "ArrowRight" ? 1 : -1;
  return tabs[(tabs.indexOf(activeTab) + step + tabs.length) % tabs.length];
}
