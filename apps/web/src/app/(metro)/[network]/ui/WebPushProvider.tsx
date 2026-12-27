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
  type StoredWebPushPreferences,
  type WebPushPermission,
} from "@/app/(metro)/[network]/lib/web-push";
import type { NetworkConfig } from "@/app/lib/metro/types";

interface WebPushContextValue {
  available: boolean;
  busy: boolean;
  enabled: boolean;
  error: string;
  hasPreferences: boolean;
  isLineSelected: (line: string) => boolean;
  permission: WebPushPermission;
  removeSubscription: () => Promise<void>;
  requiresHomeScreenInstallation: boolean;
  selectedLines: string[];
  setEnabled: (enabled: boolean) => Promise<void>;
  toggleLine: (line: string) => Promise<void>;
}

const WebPushContext = createContext<WebPushContextValue | null>(null);
const VAPID_PUBLIC_KEY = process.env.NEXT_PUBLIC_WEB_PUSH_VAPID_PUBLIC_KEY || "";
const MISSING_SUBSCRIPTION_MESSAGE =
  "A subscrição deste browser deixou de existir. Volta a ativar as notificações.";
const REVOKED_PERMISSION_MESSAGE =
  "A permissão deixou de estar ativa. As notificações foram desativadas.";

interface PreferencesReconciliation {
  preferences: StoredWebPushPreferences;
  reason: string;
}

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
        if (!storedPreferences?.enabled) return;

        const reconciliation = await reconcileEnabledPreferences(
          storedPreferences,
          support.supported && supportsNetworkNotifications,
        );
        if (!isActive || !reconciliation) return;

        setPreferences(reconciliation.preferences);
        setEnabledState(false);
        setError(reconciliation.reason);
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
      const enabledPreferences = { ...pendingPreferences, enabled: true };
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
      return;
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
    } catch (lineError) {
      setError(errorMessage(lineError));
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

  const selectedLines = useMemo(() => preferences?.lines ?? [], [preferences]);
  const contextValue = useMemo<WebPushContextValue>(() => ({
    available,
    busy,
    enabled,
    error,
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
 * a uma subscrição reais. Devolve as preferências desativadas e o motivo quando não
 * correspondem, ou `null` quando está tudo coerente.
 */
async function reconcileEnabledPreferences(
  storedPreferences: StoredWebPushPreferences,
  canUseNetworkPush: boolean,
): Promise<PreferencesReconciliation | null> {
  if (currentWebPushPermission() !== "granted") {
    const disabledPreferences = await disableStoredPreferences(storedPreferences);
    return { preferences: disabledPreferences, reason: REVOKED_PERMISSION_MESSAGE };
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
  const disabledPreferences = { ...storedPreferences, enabled: false };
  await deleteWebPushSubscription(storedPreferences.installationId);
  saveWebPushPreferences(localStorage, disabledPreferences);
  return { preferences: disabledPreferences, reason: MISSING_SUBSCRIPTION_MESSAGE };
}

/** Desativa as notificações no browser quando possível e, em alternativa, apenas no servidor. */
async function disableStoredPreferences(
  preferences: StoredWebPushPreferences,
): Promise<StoredWebPushPreferences> {
  clearWebPushSyncRecord(localStorage);
  const registration = await readyServiceWorkerIfAvailable();
  let disabledPreferences: StoredWebPushPreferences;
  if (registration) {
    disabledPreferences = await disableWebPush(preferences, registration);
  } else {
    await deleteWebPushSubscription(preferences.installationId);
    disabledPreferences = { ...preferences, enabled: false };
  }
  saveWebPushPreferences(localStorage, disabledPreferences);
  return disabledPreferences;
}

async function readyServiceWorkerIfAvailable(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return null;

  const registration = await waitForReadyServiceWorker(navigator.serviceWorker);
  return registration.pushManager ? registration : null;
}
