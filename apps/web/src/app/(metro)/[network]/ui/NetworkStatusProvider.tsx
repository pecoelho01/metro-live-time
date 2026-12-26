"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useSelectedLayoutSegment } from "next/navigation";
import type { NetworkConfig } from "@/app/lib/metro/types";
import { parseLisbonStatus, type LineStatus } from "@/app/(metro)/[network]/lib/status-utils";

const STATUS_REFRESH_MS = 30_000;

interface NetworkStatusValue {
  lines: LineStatus[];
  loading: boolean;
  error: boolean;
  refresh: () => Promise<void>;
}

const NetworkStatusContext = createContext<NetworkStatusValue | null>(null);

export function NetworkStatusProvider({ network, children }: {
  network: NetworkConfig;
  children: ReactNode;
}) {
  const segment = useSelectedLayoutSegment();
  // Só a página inicial, as estações e as linhas mostram o estado. Uma página nova que use `useNetworkStatus`
  // tem de ser acrescentada aqui; caso contrário, fica sem dados.
  const isStatusShown = segment === null || segment === "estacoes" || segment === "linhas";
  const discardCount = useRef(0);
  const [lines, setLines] = useState<LineStatus[]>(() => {
    return network.dataMode === "estimated"
      ? network.statusLines.map((line) => ({ line, value: "Estimado" }))
      : [];
  });
  const [loading, setLoading] = useState(network.dataMode === "live");
  const [error, setError] = useState(false);

  const refresh = useCallback(async () => {
    if (network.dataMode === "estimated") return;

    const discardCountAtStart = discardCount.current;
    // Uma resposta pedida antes de o estado ser descartado já é antiga e não pode voltar a preenchê-lo.
    function isOutdated() {
      return discardCount.current !== discardCountAtStart;
    }

    try {
      setError(false);
      const response = await fetch("/api/status", { cache: "no-store" });
      const payload: unknown = await response.json();
      if (!response.ok) throw new Error("Não foi possível consultar o estado da rede.");
      if (!isOutdated()) setLines(parseLisbonStatus(payload));
    } catch {
      if (!isOutdated()) setError(true);
    } finally {
      if (!isOutdated()) setLoading(false);
    }
  }, [network.dataMode]);

  const discardStatus = useCallback(() => {
    discardCount.current += 1;
    setLines([]);
    setError(false);
    setLoading(true);
  }, []);

  useEffect(() => {
    if (network.dataMode === "estimated") return;

    if (!isStatusShown) {
      // Uma visita curta a outra página mantém o estado; depois disso, seria mostrado como atual sem o ser.
      const discardTimer = window.setTimeout(discardStatus, STATUS_REFRESH_MS);
      return () => window.clearTimeout(discardTimer);
    }

    // Inicia a consulta remota e mantém o estado da rede sincronizado por polling.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
    const refreshTimer = window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, STATUS_REFRESH_MS);

    return () => window.clearInterval(refreshTimer);
  }, [network.dataMode, isStatusShown, refresh, discardStatus]);

  const value = useMemo(() => ({ lines, loading, error, refresh }), [lines, loading, error, refresh]);

  return (
    <NetworkStatusContext.Provider value={value}>
      {children}
    </NetworkStatusContext.Provider>
  );
}

export function useNetworkStatus(): NetworkStatusValue {
  const context = useContext(NetworkStatusContext);
  if (!context) throw new Error("useNetworkStatus tem de ser usado dentro de NetworkStatusProvider.");
  return context;
}
