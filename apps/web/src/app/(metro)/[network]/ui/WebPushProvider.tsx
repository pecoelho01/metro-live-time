"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  browserWebPushSupport,
  clearWebPushPreferences,
  clearWebPushSyncRecord,
  createWebPushInstallationId,
  currentWebPushPermission,
  deleteWebPushSubscription,
  disableWebPush,
  isWebPushRecentlySynchronized,
  loadWebPushPreferences,
  requestWebPushSubscription,
  saveWebPushPreferences,
  synchronizeAndRecordWebPush,
  unsubscribeWebPush,
  waitForReadyServiceWorker,
  withoutWebPushLoss,
  type StoredWebPushPreferences,
  type WebPushLossReason,
  type WebPushPermission,
} from "@/app/(metro)/[network]/lib/web-push";
import type { NetworkConfig } from "@/app/lib/metro/types";

interface WebPushContextValue {
  available: boolean;
  busy: boolean;
  dismissLoss: () => void;
  enabled: boolean;
  error: string;
  hasPendingLoss: boolean;
  hasPreferences: boolean;
  isLineSelected: (line: string) => boolean;
  permission: WebPushPermission;
  removeSubscription: () => Promise<void>;
  requiresHomeScreenInstallation: boolean;
  selectedLines: string[];
  setEnabled: (enabled: boolean) => Promise<void>;
  /** Devolve `false` quando a alteração não ficou guardada. */
  toggleLine: (line: string) => Promise<boolean>;
}

const WebPushContext = createContext<WebPushContextValue | null>(null);
const VAPID_PUBLIC_KEY = process.env.NEXT_PUBLIC_WEB_PUSH_VAPID_PUBLIC_KEY || "";
const MISSING_SUBSCRIPTION_MESSAGE =
  "A subscrição deste browser deixou de existir. Volta a ativar as notificações.";
const REVOKED_PERMISSION_MESSAGE =
  "A permissão deixou de estar ativa. As notificações foram desativadas.";
const LOSS_MESSAGES: Record<WebPushLossReason, string> = {
  "missing-subscription": MISSING_SUBSCRIPTION_MESSAGE,
  "revoked-permission": REVOKED_PERMISSION_MESSAGE,
};

export function WebPushProvider({ children, network }: {
  children: ReactNode;
  network: NetworkConfig;
}) {
  const [available, setAvailable] = useState(false);
  const [busy, setBusy] = useState(true);
  const [enabled, setEnabledState] = useState(false);
  const [error, setError] = useState("");
  const [permission, setPermission] = useState<WebPushPermission>("unsupported");
  const [preferences, setPreferences] = useState<StoredWebPushPreferences | null>(null);
  const [requiresHomeScreenInstallation, setRequiresHomeScreenInstallation] = useState(false);

  const supportsNetworkNotifications = network.dataMode === "live";

  useEffect(() => {
    let isActive = true;

    async function initialize() {
      const support = browserWebPushSupport();
      if (!isActive) return;

      setAvailable(support.supported && supportsNetworkNotifications);
      setRequiresHomeScreenInstallation(support.requiresHomeScreenInstallation);
      setPermission(currentWebPushPermission());

      try {
        const storedPreferences = loadWebPushPreferences(localStorage, network);
        if (!isActive) return;

        setPreferences(storedPreferences);
        setEnabledState(Boolean(storedPreferences?.enabled));
        if (storedPreferences?.lossReason) setError(LOSS_MESSAGES[storedPreferences.lossReason]);
        if (!storedPreferences?.enabled) return;

        const lossReason = await reconcileEnabledPreferences(
          storedPreferences,
          support.supported && supportsNetworkNotifications,
        );
        if (!isActive || !lossReason) return;

        setPreferences({ ...storedPreferences, enabled: false, lossReason });
        setEnabledState(false);
        setError(LOSS_MESSAGES[lossReason]);
      } catch (initializationError) {
        if (isActive) setError(errorMessage(initializationError));
      } finally {
        if (isActive) setBusy(false);
      }
    }

    void initialize();
    return () => {
      isActive = false;
    };
  }, [network, supportsNetworkNotifications]);

  const enableNotifications = useCallback(async () => {
    if (!available) {
      setError("As notificações Web Push não estão disponíveis neste browser ou nesta rede.");
      return;
    }

    setBusy(true);
    setError("");
    try {
      const installationId = preferences?.installationId ?? createWebPushInstallationId();
      const pendingPreferences: StoredWebPushPreferences = preferences ?? {
        installationId,
        enabled: false,
        network: network.slug,
        lines: [],
      };
      saveWebPushPreferences(localStorage, pendingPreferences);

      const registration = await waitForReadyServiceWorker(navigator.serviceWorker);
      const subscription = await requestWebPushSubscription({
        registration,
        vapidPublicKey: VAPID_PUBLIC_KEY,
      });
      const enabledPreferences = { ...withoutWebPushLoss(pendingPreferences), enabled: true };
      await synchronizeAndRecordWebPush(localStorage, enabledPreferences, subscription);
      saveWebPushPreferences(localStorage, enabledPreferences);

      setPreferences(enabledPreferences);
      setEnabledState(true);
      setPermission(Notification.permission);
    } catch (activationError) {
      setPermission(currentWebPushPermission());
      setError(errorMessage(activationError));
    } finally {
      setBusy(false);
    }
  }, [available, network.slug, preferences]);

  const disableNotifications = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      if (preferences) {
        const disabledPreferences = await disableStoredPreferences(preferences);
        saveWebPushPreferences(localStorage, disabledPreferences);
        setPreferences(disabledPreferences);
      }
      setEnabledState(false);
    } catch (disableError) {
      setError(errorMessage(disableError));
    } finally {
      setBusy(false);
    }
  }, [preferences]);

  const setNotificationsEnabled = useCallback(async (nextEnabled: boolean) => {
    if (nextEnabled) {
      await enableNotifications();
    } else {
      await disableNotifications();
    }
  }, [disableNotifications, enableNotifications]);

  const toggleLine = useCallback(async (line: string) => {
    if (!enabled || !preferences || !network.statusLines.includes(line)) {
      setError("Ativa primeiro as notificações nas Definições.");
      return false;
    }

    setBusy(true);
    setError("");
    try {
      const registration = await waitForReadyServiceWorker(navigator.serviceWorker);
      const subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        throw new Error(MISSING_SUBSCRIPTION_MESSAGE);
      }

      const lines = preferences.lines.includes(line)
        ? preferences.lines.filter((selectedLine) => selectedLine !== line)
        : [...preferences.lines, line];
      const nextPreferences = { ...preferences, lines };
      await synchronizeAndRecordWebPush(localStorage, nextPreferences, subscription);
      saveWebPushPreferences(localStorage, nextPreferences);
      setPreferences(nextPreferences);
      return true;
    } catch (lineError) {
      setError(errorMessage(lineError));
      return false;
    } finally {
      setBusy(false);
    }
  }, [enabled, network.statusLines, preferences]);

  const removeSubscription = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      clearWebPushSyncRecord(localStorage);
      const registration = await readyServiceWorkerIfAvailable();
      if (preferences) await deleteWebPushSubscription(preferences.installationId);
      if (registration) await unsubscribeWebPush(registration);
      clearWebPushPreferences(localStorage);

      setPreferences(null);
      setEnabledState(false);
    } catch (removalError) {
      setError(errorMessage(removalError));
    } finally {
      setBusy(false);
    }
  }, [preferences]);

  const dismissLoss = useCallback(() => {
    setError("");
    try {
      // Outro separador pode ter reativado as notificações: parte do que está guardado, não do que está em memória.
      const storedPreferences = loadWebPushPreferences(localStorage, network);
      if (storedPreferences?.lossReason) {
        saveWebPushPreferences(localStorage, withoutWebPushLoss(storedPreferences));
      }
      setPreferences(storedPreferences && withoutWebPushLoss(storedPreferences));
      setEnabledState(Boolean(storedPreferences?.enabled));
    } catch {
      // Sem armazenamento, o aviso é dispensado só até ao próximo carregamento.
      setPreferences((currentPreferences) => currentPreferences && withoutWebPushLoss(currentPreferences));
    }
  }, [network]);

  const selectedLines = useMemo(() => preferences?.lines ?? [], [preferences]);
  const contextValue = useMemo<WebPushContextValue>(() => ({
    available,
    busy,
    dismissLoss,
    enabled,
    error,
    hasPendingLoss: preferences?.lossReason !== undefined,
    hasPreferences: preferences !== null,
    isLineSelected: (line) => selectedLines.includes(line),
    permission,
    removeSubscription,
    requiresHomeScreenInstallation,
    selectedLines,
    setEnabled: setNotificationsEnabled,
    toggleLine,
  }), [
    available,
    busy,
    dismissLoss,
    enabled,
    error,
    permission,
    preferences,
    removeSubscription,
    requiresHomeScreenInstallation,
    selectedLines,
    setNotificationsEnabled,
    toggleLine,
  ]);

  return (
    <WebPushContext.Provider value={contextValue}>
      {children}
    </WebPushContext.Provider>
  );
}

export function useWebPush(): WebPushContextValue {
  const webPush = useContext(WebPushContext);
  if (!webPush) throw new Error("useWebPush deve ser usado dentro de WebPushProvider.");
  return webPush;
}

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message
    ? error.message
    : "Não foi possível concluir a operação de notificações.";
}

/**
 * Confirma que preferências ativas guardadas ainda correspondem a uma permissão e
 * a uma subscrição reais. Quando não correspondem, desativa-as e devolve o motivo; devolve
 * `null` quando está tudo coerente. Se o servidor não responder, falha antes de guardar: as
 * preferências continuam ativas e o próximo carregamento volta a tentar.
 */
async function reconcileEnabledPreferences(
  storedPreferences: StoredWebPushPreferences,
  canUseNetworkPush: boolean,
): Promise<WebPushLossReason | null> {
  if (currentWebPushPermission() !== "granted") {
    await disableStoredPreferences(storedPreferences);
    return recordWebPushLoss(storedPreferences, "revoked-permission");
  }
  if (!canUseNetworkPush || Notification.permission !== "granted") {
    return null;
  }

  const registration = await waitForReadyServiceWorker(navigator.serviceWorker);
  const subscription = await registration.pushManager.getSubscription();
  if (subscription) {
    if (!await isWebPushRecentlySynchronized(localStorage, storedPreferences, subscription)) {
      await synchronizeAndRecordWebPush(localStorage, storedPreferences, subscription);
    }
    return null;
  }

  clearWebPushSyncRecord(localStorage);
  await deleteWebPushSubscription(storedPreferences.installationId);
  return recordWebPushLoss(storedPreferences, "missing-subscription");
}

function recordWebPushLoss(preferences: StoredWebPushPreferences, lossReason: WebPushLossReason) {
  try {
    saveWebPushPreferences(localStorage, { ...preferences, enabled: false, lossReason });
  } catch {
    // O aviso aparece na mesma; sem o registo, o próximo carregamento volta a detetar a perda.
  }
  return lossReason;
}

/** Desativa as notificações no browser quando possível e, em alternativa, apenas no servidor. */
async function disableStoredPreferences(
  preferences: StoredWebPushPreferences,
): Promise<StoredWebPushPreferences> {
  clearWebPushSyncRecord(localStorage);
  const registration = await readyServiceWorkerIfAvailable();
  if (registration) return disableWebPush(preferences, registration);

  await deleteWebPushSubscription(preferences.installationId);
  return { ...preferences, enabled: false };
}

async function readyServiceWorkerIfAvailable(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return null;

  const registration = await waitForReadyServiceWorker(navigator.serviceWorker);
  return registration.pushManager ? registration : null;
}
