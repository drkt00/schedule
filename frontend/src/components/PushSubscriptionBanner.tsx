import { useCallback, useEffect, useMemo, useState } from "react";
import {
  fetchPushConfig,
  subscribeToScheduleUpdates,
  unsubscribeFromScheduleUpdates
} from "../api/notifications";

interface PushSubscriptionBannerProps {
  mode: "student" | "teacher";
  groupId?: string | null;
  teacherId?: string | null;
}

const urlBase64ToUint8Array = (base64: string) => {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const base64Safe = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64Safe);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
};

const PushSubscriptionBanner = ({ mode, groupId, teacherId }: PushSubscriptionBannerProps) => {
  const [supported, setSupported] = useState(false);
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [configLoaded, setConfigLoaded] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission>(() =>
    typeof Notification === "undefined" ? "default" : Notification.permission
  );
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const isSupported =
      typeof window !== "undefined" &&
      "serviceWorker" in navigator &&
      "PushManager" in window &&
      typeof Notification !== "undefined";
    setSupported(isSupported);

    if (!isSupported) {
      setConfigLoaded(true);
      return;
    }

    fetchPushConfig()
      .then((config) => {
        setPublicKey(config.enabled ? config.publicKey : null);
        setConfigLoaded(true);
      })
      .catch(() => {
        setConfigLoaded(true);
      });

    navigator.serviceWorker.ready
      .then((registration) => registration.pushManager.getSubscription())
      .then((subscription) => {
        setEnabled(Boolean(subscription));
      })
      .catch(() => {
        setEnabled(false);
      });
  }, []);

  useEffect(() => {
    if (typeof Notification !== "undefined") {
      setPermission(Notification.permission);
    }
  }, [enabled]);

  const studentNeedsGroup = useMemo(
    () => mode === "student" && (!groupId || groupId.trim().length === 0),
    [mode, groupId]
  );

  const canRender = supported && configLoaded && publicKey;

  const handleEnable = useCallback(async () => {
    if (!publicKey) {
      setError("Сервер не підтримує push-сповіщення");
      return;
    }
    if (studentNeedsGroup) {
      setError("Оберіть групу, щоб отримувати сповіщення");
      return;
    }

    setBusy(true);
    setStatus(null);
    setError(null);

    try {
      if (typeof Notification === "undefined") {
        throw new Error("Браузер не підтримує сповіщення");
      }

      let permissionResult = permission;
      if (permission === "default") {
        permissionResult = await Notification.requestPermission();
        setPermission(permissionResult);
      }

      if (permissionResult !== "granted") {
        setError("Дозвіл на сповіщення не наданий");
        return;
      }

      const registration = await navigator.serviceWorker.ready;
      const existing = await registration.pushManager.getSubscription();
      if (existing) {
        await existing.unsubscribe();
      }

      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey)
      });

      const scope: Record<string, string> = {};
      if (mode === "student" && groupId) {
        scope.groupId = groupId;
      }
      if (mode === "teacher" && teacherId) {
        scope.teacherId = teacherId;
      }

      await subscribeToScheduleUpdates(
        subscription,
        Object.keys(scope).length > 0 ? scope : undefined
      );
      setEnabled(true);
      setStatus("Сповіщення активовано");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Не вдалося увімкнути сповіщення";
      setError(message);
    } finally {
      setBusy(false);
    }
  }, [groupId, mode, permission, publicKey, studentNeedsGroup, teacherId]);

  const handleDisable = useCallback(async () => {
    setBusy(true);
    setStatus(null);
    setError(null);

    try {
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        setEnabled(false);
        setStatus("Сповіщення вимкнені");
        return;
      }

      await unsubscribeFromScheduleUpdates(subscription.endpoint);
      await subscription.unsubscribe();
      setEnabled(false);
      setStatus("Сповіщення вимкнені");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Не вдалося вимкнути сповіщення";
      setError(message);
    } finally {
      setBusy(false);
    }
  }, []);

  if (!canRender) {
    return null;
  }

  const permissionDenied = permission === "denied";

  return (
    <section className={`push-banner ${enabled ? "push-banner--active" : ""}`}>
      <div className="push-banner__content">
        <h3>Сповіщення про зміни розкладу</h3>
        {permissionDenied ? (
          <p>Дозвіл на сповіщення вимкнено у браузері. Дозвольте їх, щоб отримувати оновлення.</p>
        ) : studentNeedsGroup ? (
          <p>Збережіть свою групу у профілі, щоб отримувати сповіщення про зміни.</p>
        ) : enabled ? (
          <p>Ви отримуватимете сповіщення, щойно розклад буде оновлено.</p>
        ) : (
          <p>Натисніть, щоб отримувати push-сповіщення про зміни у вашому розкладі.</p>
        )}
      </div>
      <div className="push-banner__actions">
        {enabled ? (
          <button type="button" className="btn btn--secondary" onClick={() => void handleDisable()} disabled={busy}>
            Вимкнути
          </button>
        ) : (
          <button type="button" className="btn btn--primary" onClick={() => void handleEnable()} disabled={busy || permissionDenied}>
            Увімкнути
          </button>
        )}
      </div>
      {status && <p className="push-banner__status">{status}</p>}
      {error && <p className="push-banner__error">{error}</p>}
    </section>
  );
};

export default PushSubscriptionBanner;
