import { expect, test } from '@playwright/test';
import { seedShopAndQueue } from './api';
import { e2eStamp, guestJoinsViaOtp, phoneFor } from './helpers';

test.describe('Customer one-time OTP login + 1-tap repeat join', () => {
  test('logs in once, joins with one tap, then re-joins on a return visit without OTP again', async ({
    page,
  }) => {
    const stamp = e2eStamp();
    const phone = phoneFor(stamp);
    const { shop } = await seedShopAndQueue(stamp);

    // First visit as a guest: the join button sends them through OTP login.
    await guestJoinsViaOtp(page, shop.slug, phone, 'Maya Patel');

    // Redirected back to the shop; the remembered name enables a one-tap join.
    await expect(page).toHaveURL(new RegExp(`/s/${shop.slug}$`));
    await expect(page.getByText(/Logged in as Maya Patel/)).toBeVisible();

    await page.getByRole('button', { name: 'Join Queue in 1 Tap' }).click();
    await expect(page).toHaveURL(/\/t\/[0-9a-f-]+/);
    await expect(page.getByText(/A-00\d/)).toBeVisible();

    // Leave this ticket.
    await page.getByRole('button', { name: 'Leave Queue' }).click();
    await expect(page).toHaveURL('/');

    // Return visit: the HttpOnly session cookie means one tap, no OTP screen.
    await page.goto(`/s/${shop.slug}`);
    await expect(page.getByText(/Logged in as Maya Patel/)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Join Queue in 1 Tap' })).toHaveCount(0);

    await page.getByRole('button', { name: 'Join Queue in 1 Tap' }).click();
    await expect(page).toHaveURL(/\/t\/[0-9a-f-]+/);
    await expect(page.getByRole('button', { name: 'Leave Queue' })).toBeVisible();

    // Sign out from the directory header: clears client token cache & switches to Sign in.
    await page.getByRole('button', { name: 'Leave Queue' }).click();
    await expect(page).toHaveURL('/');
    await expect(page.getByText('Hi, Maya Patel')).toBeVisible();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page.getByText('Signed out on this device.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();
  });
});
