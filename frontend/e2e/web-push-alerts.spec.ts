import { expect, test } from '@playwright/test';
import { callNext, customerSession, seedShopAndQueue } from './api';
import { e2eStamp, guestJoinsViaOtp, oneTapJoin, phoneFor } from './helpers';

const API = 'http://localhost:5173/api/v1';

interface VibrateHost {
  queupVibrateCalls?: unknown[];
  navigator: {
    vibrate?: (pattern: unknown) => boolean;
  };
}

test.describe('Web Push API, vibration & live ticket alert controls', () => {
  test('enforces customer auth on /push/subscriptions and serves /push/vapid-public-key', async ({
    request,
  }) => {
    const stamp = e2eStamp();
    const { shop } = await seedShopAndQueue(stamp);

    const configRes = await request.get(`${API}/push/vapid-public-key`);
    expect(configRes.status()).toBe(200);
    const configBody = (await configRes.json()) as { enabled: boolean; publicKey?: string };
    expect(typeof configBody.enabled).toBe('boolean');

    const endpoint = `https://push.example.test/e2e/${stamp}`;
    const payload = {
      endpoint,
      p256dh: 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFg',
      auth: 'e2e-auth-secret',
    };

    const anonRes = await request.post(`${API}/push/subscriptions`, { data: payload });
    expect(anonRes.status()).toBe(401);

    const bizRes = await request.post(`${API}/push/subscriptions`, {
      headers: { Authorization: `Bearer ${shop.ownerToken}` },
      data: payload,
    });
    expect(bizRes.status()).toBe(403);

    const customerToken = await customerSession(phoneFor(stamp), 'Push Customer');
    const createRes = await request.post(`${API}/push/subscriptions`, {
      headers: { Authorization: `Bearer ${customerToken}` },
      data: payload,
    });
    expect(createRes.status()).toBe(204);

    const deleteRes = await request.delete(
      `${API}/push/subscriptions?endpoint=${encodeURIComponent(endpoint)}`,
      {
        headers: { Authorization: `Bearer ${customerToken}` },
      },
    );
    expect(deleteRes.status()).toBe(204);
  });

  test('triggers vibration on Test alert and CALLED transition with dismiss control', async ({
    page,
  }) => {
    const stamp = e2eStamp();
    const { shop, queue } = await seedShopAndQueue(stamp);
    const phone = phoneFor(stamp);

    await page.addInitScript(() => {
      const host = globalThis as unknown as VibrateHost;
      const recorded: unknown[] = [];
      host.queupVibrateCalls = recorded;
      Object.defineProperty(host.navigator, 'vibrate', {
        configurable: true,
        value: (pattern: unknown) => {
          recorded.push(pattern);
          return true;
        },
      });
    });

    await guestJoinsViaOtp(page, shop.slug, phone, 'Alert Tester');
    await oneTapJoin(page, shop.slug);
    await expect(page).toHaveURL(/\/t\/[0-9a-f-]+/);
    await expect(page.getByText('Turn Alert Active')).toBeVisible();

    await page.getByRole('button', { name: 'Test alert sound and vibration' }).click();

    const afterTestCalls = await page.evaluate(
      () => (globalThis as unknown as VibrateHost).queupVibrateCalls ?? [],
    );
    expect(afterTestCalls).toContainEqual([140, 80, 140]);

    await callNext(shop.ownerToken, queue.id);

    const dismissButton = page.getByRole('button', {
      name: /i'm on my way — dismiss alert/i,
    });
    await expect(dismissButton).toBeVisible();

    const afterCalledCalls = await page.evaluate(
      () => (globalThis as unknown as VibrateHost).queupVibrateCalls ?? [],
    );
    expect(afterCalledCalls).toContainEqual([300, 120, 300, 120, 500]);

    await dismissButton.click();
    await expect(dismissButton).toBeHidden();
  });
});
