"use client";

import { useEffect } from "react";

/** Se o código do mapa 3D não chegar (rede, novo deploy), o diagrama substitui-o em vez da página de erro. */
export function loadNetworkMap3D() {
  return import("@/app/(metro)/[network]/mapa/ui/NetworkMap3D")
    .then((module) => module.NetworkMap3D)
    .catch(() => UnavailableNetworkMap3D);
}

function UnavailableNetworkMap3D({ onUnavailable }: { onUnavailable: (canRecover: boolean) => void }) {
  useEffect(() => {
    onUnavailable(false);
  }, [onUnavailable]);

  return null;
}
