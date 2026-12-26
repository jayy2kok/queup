import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  enableBrowserAlerts,
  ensurePushSubscription,
  showLocalNotification,
  urlBase64ToUint8Array,
} from './push';

const endpointMocks = vi.hoisted(() => ({
  fetchPushConfig: vi.fn(),
  registerPushSubscription: vi.fn(),
  unregisterPushSubscription: vi.fn(),
}));

vi.mock('@/lib/api/endpoints', () => ({
  fetchPushConfig: endpointMocks.fetchPushConfig,
  registerPushSubscription: endpointMocks.registerPushSubscription,
  unregisterPushSubscription: endpointMocks.unregisterPushSubscription,
}));

describe('push notification helpers', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('decodes base64url VAPID public keys into Uint8Array', () => {
    const bytes = urlBase64ToUint8Array('SGVsbG8');
    expect(Array.from(bytes)).toEqual([72, 101, 108, 108, 111]);
  });

  it('requests permission and registers PushManager subscription when enabled', async () => {
    const mockSub = {
      endpoint: 'https://push.example.test/sub/1',
      toJSON: () => ({
        keys: { p256dh: 'pub-key-123', auth: 'auth-key-456' },
      }),
      getKey: vi.fn(),
    };
    const mockReg = {
      pushManager: {
        getSubscription: vi.fn(async () => null),
        subscribe: vi.fn(async () => mockSub),
      },
      showNotification: vi.fn(async () => undefined),
    };

    Object.defineProperty(window, 'Notification', {
      configurable: true,
      value: {
        permission: 'default',
        requestPermission: vi.fn(async () => {
          (window.Notification as { permission: NotificationPermission }).permission = 'granted';
          return 'granted' as NotificationPermission;
        }),
      },
    });
    Object.defineProperty(window, 'PushManager', {
      configurable: true,
      value: function PushManagerStub() {},
    });
    Object.defineProperty(window.navigator, 'serviceWorker', {
      configurable: true,
      value: {
        register: vi.fn(async () => mockReg),
        getRegistration: vi.fn(async () => mockReg),
        ready: Promise.resolve(mockReg),
      },
    });

    endpointMocks.fetchPushConfig.mockResolvedValue({
      enabled: true,
      publicKey:
        'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U',
    });
    endpointMocks.registerPushSubscription.mockResolvedValue(undefined);

    const result = await enableBrowserAlerts();

    expect(result).toEqual({ permission: 'granted', pushSubscribed: true });
    expect(endpointMocks.registerPushSubscription).toHaveBeenCalledWith(
      expect.objectContaining({
        endpoint: 'https://push.example.test/sub/1',
        p256dh: 'pub-key-123',
        auth: 'auth-key-456',
      }),
    );

    await showLocalNotification({
      title: 'Your turn!',
      body: 'Go to counter 1',
      url: '/tickets/1',
      tag: 'tag-1',
      requireInteraction: true,
      vibrate: [300, 120, 300],
    });
    expect(mockReg.showNotification).toHaveBeenCalledWith(
      'Your turn!',
      expect.objectContaining({
        body: 'Go to counter 1',
        requireInteraction: true,
        tag: 'tag-1',
      }),
    );
  });

  it('returns false when VAPID is disabled on the server', async () => {
    Object.defineProperty(window, 'Notification', {
      configurable: true,
      value: { permission: 'granted' },
    });
    Object.defineProperty(window, 'PushManager', {
      configurable: true,
      value: function PushManagerStub() {},
    });
    Object.defineProperty(window.navigator, 'serviceWorker', {
      configurable: true,
      value: {
        register: vi.fn(async () => ({})),
        ready: Promise.resolve({}),
      },
    });
    endpointMocks.fetchPushConfig.mockResolvedValue({ enabled: false });

    await expect(ensurePushSubscription()).resolves.toBe(false);
    expect(endpointMocks.registerPushSubscription).not.toHaveBeenCalled();
  });
});
