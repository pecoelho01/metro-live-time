"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ServiceStatusPayload } from "@/app/lib/service-status.types";
import { startVisiblePolling } from "@/app/lib/visible-polling";
import { parseServiceStatus } from "@/app/status/lib/service-status-payload";

export const SERVICE_STATUS_REFRESH_MS = 60_000;

export function useServiceStatus() {
  const requestCount = useRef(0);
  const latestSettledRequest = useRef(0);
  const lastRequestAt = useRef(0);
  const [payload, setPayload] = useState<ServiceStatusPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const refresh = useCallback(async () => {
    requestCount.current += 1;
    const requestNumber = requestCount.current;
    lastRequestAt.current = Date.now();
    let updatedPayload: ServiceStatusPayload | null;

    try {
      const response = await fetch("/api/service-status", { cache: "no-store" });
      if (!response.ok) throw new Error("Não foi possível consultar o estado das fontes de dados.");
      updatedPayload = parseServiceStatus(await response.json());
    } catch {
      updatedPayload = null;
    }

    // Um pedido mais recente já terminou: este resultado é antigo.
    if (requestNumber <= latestSettledRequest.current) return;

    latestSettledRequest.current = requestNumber;
    if (updatedPayload) setPayload(updatedPayload);
    // O erro só muda no fim do pedido, para o aviso não desaparecer e voltar a cada tentativa falhada.
    setError(updatedPayload === null);
    setLoading(false);
  }, []);

  useEffect(() => {
    // Inicia a consulta remota e mantém o estado das fontes atualizado por polling.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
    return startVisiblePolling({
      refresh,
      intervalMs: SERVICE_STATUS_REFRESH_MS,
      getLastRequestAt: () => lastRequestAt.current,
    });
  }, [refresh]);

  return { payload, loading, error, refresh };
}
