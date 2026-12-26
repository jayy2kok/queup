import {
  fetchPushConfig,
  registerPushSubscription,
  unregisterPushSubscription,
} from '@/lib/api/endpoints';

export type BrowserNotificationPermission = NotificationPermission | 'unsupported';

export interface LocalNotificationOptions {
  title: string;
  body: string;
  url?: string;
  tag?: string;
  requireInteraction?: boolean;
  vibrate?: number[];
}

export interface EnableAlertsResult {
  permission: BrowserNotificationPermission;
  pushSubscribed: boolean;
}

/** Current browser Notification permission status, or `'unsupported'` if unavailable. */
export function getNotificationPermission(): BrowserNotificationPermission {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

/** Whether this browser supports Service Worker + PushManager Web Push subscriptions. */
export function isWebPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window
  );
}

/** Decode a URL-safe Base64 VAPID public key into an ArrayBuffer-backed Uint8Array. */
export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  const output = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) {
    output[i] = raw.charCodeAt(i);
  }
  return output;
}

function bufferToBase64Url(buffer: ArrayBuffer | null): string {
  if (!buffer) {
    return '';
  }
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window.btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

let swRegistrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;

/**
 * Register the QueUp service worker once per page lifecycle.
 * Safe no-op in non-browser or unsupported environments.
 */
export function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return Promise.resolve(null);
  }
  if (!swRegistrationPromise) {
    swRegistrationPromise = navigator.serviceWorker.register('/sw.js').catch(() => null);
  }
  return swRegistrationPromise;
}

/**
 * Ensure the authenticated customer's browser is subscribed to Web Push when
 * Notification permission is already `'granted'` and the backend has VAPID enabled.
 */
export async function ensurePushSubscription(): Promise<boolean> {
  if (!isWebPushSupported() || Notification.permission !== 'granted') {
    return false;
  }
  try {
    const config = await fetchPushConfig();
    if (!config.enabled || !config.publicKey) {
      return false;
    }
    const registration = (await registerServiceWorker()) ?? (await navigator.serviceWorker.ready);
    if (!registration?.pushManager) {
      return false;
    }

    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(config.publicKey),
      });
    }

    const json = subscription.toJSON();
    const p256dh = json.keys?.p256dh ?? bufferToBase64Url(subscription.getKey('p256dh'));
    const auth = json.keys?.auth ?? bufferToBase64Url(subscription.getKey('auth'));
    if (!subscription.endpoint || !p256dh || !auth) {
      return false;
    }

    await registerPushSubscription({
      endpoint: subscription.endpoint,
      p256dh,
      auth,
      userAgent: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 512) : undefined,
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Request browser Notification permission (when not yet decided) and subscribe
 * to Web Push if granted. Must be called from a user interaction handler.
 */
export async function enableBrowserAlerts(): Promise<EnableAlertsResult> {
  const current = getNotificationPermission();
  if (current === 'unsupported') {
    return { permission: 'unsupported', pushSubscribed: false };
  }

  let permission: NotificationPermission = current;
  if (current === 'default') {
    try {
      permission = await Notification.requestPermission();
    } catch {
      permission = Notification.permission;
    }
  }

  if (permission !== 'granted') {
    return { permission, pushSubscribed: false };
  }

  const pushSubscribed = await ensurePushSubscription();
  return { permission, pushSubscribed };
}

/** Unsubscribe from Web Push and remove the subscription on the backend. */
export async function disableBrowserAlerts(): Promise<void> {
  if (!isWebPushSupported()) {
    return;
  }
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    const subscription = await registration?.pushManager.getSubscription();
    if (!subscription) {
      return;
    }
    await unregisterPushSubscription(subscription.endpoint).catch(() => {});
    await subscription.unsubscribe().catch(() => {});
  } catch {
    // Best effort cleanup.
  }
}

/**
 * Show an OS-level notification via the active Service Worker registration
 * (required on Android Chrome, which disallows `new Notification()` directly),
 * falling back to `new Notification()` on desktop browsers without an active SW.
 */
export async function showLocalNotification(options: LocalNotificationOptions): Promise<void> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return;
  }
  if (Notification.permission !== 'granted') {
    return;
  }

  const notificationOptions: NotificationOptions & {
    vibrate?: number[];
    renotify?: boolean;
  } = {
    body: options.body,
    icon: '/icon.svg',
    badge: '/icon.svg',
    tag: options.tag,
    renotify: Boolean(options.tag),
    requireInteraction: Boolean(options.requireInteraction),
    vibrate: options.vibrate,
    data: { url: options.url ?? window.location.pathname },
  };

  try {
    if ('serviceWorker' in navigator) {
      const registration = await navigator.serviceWorker.getRegistration();
      if (registration?.showNotification) {
        await registration.showNotification(options.title, notificationOptions);
        return;
      }
    }
    // eslint-disable-next-line no-new
    new Notification(options.title, notificationOptions);
  } catch {
    // Ignore notification display failures in restricted browser modes.
  }
}
