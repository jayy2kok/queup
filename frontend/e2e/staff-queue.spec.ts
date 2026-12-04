import { expect, test } from '@playwright/test';
import { customerSession, joinQueue, seedShopAndQueue } from './api';
import { e2eStamp, phoneFor, signInBusiness } from './helpers';

test.describe('Staff queue control deck', () => {
  test('calls, skips, recalls and serves a waiting token', async ({ page }) => {
    const stamp = e2eStamp();
    const { shop, queue } = await seedShopAndQueue(stamp);

    // Customer joins ahead of time so the board has a waiting token.
    const customerToken = await customerSession(phoneFor(stamp), 'Lena Doe');
    const token = await joinQueue(customerToken, queue.id, 'Lena Doe');

    await signInBusiness(page, shop.ownerEmail, shop.password);

    // Token is on the waiting board.
    await expect(page.getByRole('heading', { name: 'Waiting 1' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Call next' })).toBeEnabled();

    // Call next -> moves to Called with Serve/Skip.
    await page.getByRole('button', { name: 'Call next' }).click();
    await expect(page.getByRole('heading', { name: 'Called 1' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Serve' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Skip' })).toBeVisible();

    // Skip -> moves to Skipped with Recall.
    await page.getByRole('button', { name: 'Skip' }).click();
    await expect(page.getByRole('heading', { name: 'Skipped 1' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Recall' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Called 0' })).toBeVisible();

    // Recall -> back to Called.
    await page.getByRole('button', { name: 'Recall' }).click();
    await expect(page.getByRole('heading', { name: 'Called 1' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Skipped 0' })).toBeVisible();

    // Serve -> moves to Serving with Complete.
    await page.getByRole('button', { name: 'Serve' }).click();
    await expect(page.getByRole('heading', { name: 'Serving 1' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Complete' })).toBeVisible();

    // Complete -> the token leaves every active board.
    await page.getByRole('button', { name: 'Complete' }).click();
    await expect(page.getByRole('heading', { name: 'Serving 0' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Called 0' })).toBeVisible();

    // The token that was served is traceable by code across the deck lifecycle.
    await expect(page.getByText(token.tokenCode)).toHaveCount(0);
  });
});
