import { expect, test } from '@playwright/test';
import { callNext, customerSession, joinQueue, seedShopAndQueue, staffAction } from './api';
import { e2eStamp, phoneFor, signInBusiness, statCardValue } from './helpers';

test.describe('Daily analytics', () => {
  test('counts a served customer in the daily summary', async ({ page }) => {
    const stamp = e2eStamp();
    const { shop, queue } = await seedShopAndQueue(stamp);

    // One customer joins and is fully served — through to SERVED.
    const customerToken = await customerSession(phoneFor(stamp), 'Lena Doe');
    const token = await joinQueue(customerToken, queue.id, 'Lena Doe');
    await callNext(shop.ownerToken, queue.id);
    await staffAction(shop.ownerToken, token.id, 'serve');
    await staffAction(shop.ownerToken, token.id, 'complete');

    await signInBusiness(page, shop.ownerEmail, shop.password);
    await page.getByRole('tab', { name: 'Analytics' }).click();

    // Pin the service day to the API's UTC calendar day to avoid a midnight skew.
    const utcToday = new Date().toISOString().slice(0, 10);
    await page.locator('#analytics-date').fill(utcToday);
    await page.getByRole('button', { name: 'Refresh' }).click();

    await expect(statCardValue(page, 'Served')).toHaveText('1');
    await expect(statCardValue(page, 'Total tokens')).toHaveText('1');
    await expect(statCardValue(page, 'Online')).toHaveText('1');
  });
});
