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

    // Waiting token is on the board; the call-next hero is enabled.
    await expect(page.getByRole('tab', { name: /Waiting List \(1\)/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Call Next Customer/ })).toBeEnabled();

    // Call next -> the serving card shows the called token with Mark Served / Skip.
    await page.getByRole('button', { name: /Call Next Customer/ }).click();
    await expect(page.getByText('AWAITING CUSTOMER')).toBeVisible();
    await expect(page.getByRole('button', { name: /Mark Served/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Skip / No-Show' })).toBeVisible();

    // Skip -> the token moves to the skipped list; the call-next hero is enabled again.
    await page.getByRole('button', { name: 'Skip / No-Show' }).click();
    await page.getByRole('tab', { name: /Skipped List \(1\)/ }).click();
    await expect(page.getByRole('button', { name: 'Recall' })).toBeVisible();

    // Recall -> the token is called again (visible on the Called list).
    await page.getByRole('button', { name: 'Recall' }).click();
    await page.getByRole('tab', { name: /Called List \(1\)/ }).click();
    await expect(
      page.getByRole('tabpanel', { name: 'Called list' }).getByText(token.tokenCode),
    ).toBeVisible();

    // Mark served -> the token advances to SERVING (leaves the Called list).
    await page.getByRole('button', { name: /Mark Served/ }).click();
    await expect(page.getByRole('tab', { name: /Called List \(0\)/ })).toBeVisible();
  });
});
