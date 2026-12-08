import { expect, test } from '@playwright/test';
import { seedShopAndQueue } from './api';
import { OTP_CODE, e2eStamp, phoneFor } from './helpers';

test.describe('Customer one-time OTP login + 1-tap repeat join', () => {
  test('asks name once on first login, lets user edit name from header, and logs in in 1 step next time', async ({
    page,
  }) => {
    const stamp = e2eStamp();
    const phone = phoneFor(stamp);
    const { shop } = await seedShopAndQueue(stamp);

    // First visit as a guest: OTP first, then mandatory step-2 name capture with validation.
    await page.goto(`/s/${shop.slug}`);
    await page.getByRole('link', { name: 'Join Queue in 1 Tap' }).click();
    await expect(page).toHaveURL(/\/login\?returnTo=\/s\//);
    await page.locator('#phone').fill(phone);
    await page.getByRole('button', { name: 'Send OTP' }).click();
    await expect(page.locator('#otp-code')).toBeVisible();
    await page.locator('#otp-code').fill(OTP_CODE);
    await page.getByRole('button', { name: 'Verify OTP' }).click();

    await expect(page.locator('#display-name')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Skip for now' })).toHaveCount(0);
    await page.locator('#display-name').fill('123456');
    await expect(page.getByRole('alert')).toContainText('Name cannot contain only numbers.');
    await page.locator('#display-name').fill('Maya@Patel');
    await expect(page.getByRole('alert')).toContainText(
      'Name can only contain letters, numbers, and spaces.',
    );
    await page.locator('#display-name').fill('Maya Patel');
    await page.getByRole('button', { name: 'Save & Continue' }).click();

    // Redirected back to the shop; the remembered name enables a one-tap join.
    await expect(page).toHaveURL(new RegExp(`/s/${shop.slug}$`));
    await expect(page.getByText(/Logged in as Maya Patel/)).toBeVisible();

    // Edit display name directly from the top header.
    await page.getByRole('button', { name: 'Edit display name' }).click();
    await expect(page.locator('#header-display-name')).toHaveValue('Maya Patel');
    await page.locator('#header-display-name').fill('Maya Sharma');
    await page.getByRole('button', { name: 'Save name' }).click();
    await expect(page.getByText('Hi, Maya Sharma')).toBeVisible();

    await page.getByRole('button', { name: 'Join Queue in 1 Tap' }).click();
    await expect(page).toHaveURL(/\/t\/[0-9a-f-]+/);
    await expect(page.getByText(/A-00\d/)).toBeVisible();

    // Leave this ticket.
    await page.getByRole('button', { name: 'Leave Queue' }).click();
    await expect(page).toHaveURL('/');

    // Return visit: the cached token & session cookie mean one tap, no OTP screen.
    await page.goto(`/s/${shop.slug}`);
    await expect(page.getByText(/Logged in as Maya Sharma/)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Join Queue in 1 Tap' })).toHaveCount(0);

    await page.getByRole('button', { name: 'Join Queue in 1 Tap' }).click();
    await expect(page).toHaveURL(/\/t\/[0-9a-f-]+/);
    await expect(page.getByRole('button', { name: 'Leave Queue' })).toBeVisible();

    // Sign out from the directory header, then sign back in: 1 step (no name prompt).
    await page.getByRole('button', { name: 'Leave Queue' }).click();
    await expect(page).toHaveURL('/');
    await expect(page.getByText('Hi, Maya Sharma')).toBeVisible();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page.getByText('Signed out on this device.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible();

    await page.getByRole('link', { name: 'Sign in' }).click();
    await page.locator('#phone').fill(phone);
    await page.getByRole('button', { name: 'Send OTP' }).click();
    await page.locator('#otp-code').fill(OTP_CODE);
    await page.getByRole('button', { name: 'Verify OTP' }).click();

    await expect(page).toHaveURL('/');
    await expect(page.getByText('Hi, Maya Sharma')).toBeVisible();
  });
});
