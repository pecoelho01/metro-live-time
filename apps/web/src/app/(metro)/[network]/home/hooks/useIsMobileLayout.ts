"use client";

import { useSyncExternalStore } from "react";

// O mesmo breakpoint de mobile usado no CSS (ver .agents/policies/responsive-ui.md).
const MOBILE_LAYOUT_QUERY = "(max-width: 760px)";

/** Indica se o ecrã tem largura de mobile e acompanha as mudanças de largura. */
export function useIsMobileLayout(): boolean {
  return useSyncExternalStore(subscribeToMobileLayout, matchesMobileLayout, matchesMobileLayoutOnServer);
}

function subscribeToMobileLayout(onChange: () => void) {
  const mobileLayout = window.matchMedia(MOBILE_LAYOUT_QUERY);
  mobileLayout.addEventListener("change", onChange);
  return () => mobileLayout.removeEventListener("change", onChange);
}

function matchesMobileLayout() {
  return window.matchMedia(MOBILE_LAYOUT_QUERY).matches;
}

/** O servidor não conhece a largura do ecrã; o valor real é lido logo a seguir à hidratação. */
function matchesMobileLayoutOnServer() {
  return false;
}
