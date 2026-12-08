import { expect, test } from '@playwright/test';
import { OTP_CODE, e2eStamp, ownerPhoneFor } from './helpers';

test.describe('Business onboarding', () => {
  test('owner onboards a shop with phone OTP and creates its first queue from the dashboard', async ({
    page,
  }) => {
    const stamp = e2eStamp();
    const slug = `cafe-${stamp}`;
    const ownerPhone = ownerPhoneFor(stamp);

    await page.goto('/dashboard');
    await expect(page.getByRole('tab', { name: 'Create account' })).toBeVisible();

    // Fill the create-account form with passwordless phone OTP.
    await page.getByRole('tab', { name: 'Create account' }).click();
    await page.locator('#register-phone').fill(ownerPhone);
    await page.getByRole('button', { name: 'Send OTP' }).click();
    await expect(page.locator('#register-otp-code')).toBeVisible();
    await page.locator('#register-otp-code').fill(OTP_CODE);
    await page.locator('#register-email').fill(`owner-${stamp}@queup.test`);
    await page.locator('#register-name').fill(`Cafe ${stamp}`);
    await page.locator('#register-slug').fill(slug);
    await page.locator('#register-address').fill('1 Main Street');
    await page.getByRole('button', { name: 'Create account' }).click();

    // Empty-business state offers to open settings to create the first queue.
    await expect(page.getByRole('heading', { name: 'No queues yet' })).toBeVisible();

    // Switch to Settings to create the first queue.
    await page.getByRole('tab', { name: 'Settings' }).click();
    await page.getByRole('button', { name: '+ Create Queue' }).click();
    await page.locator('#new-queue-name').fill('Main Counter');
    await page.locator('#new-queue-prefix').fill('A');
    await page.getByRole('button', { name: 'Create queue', exact: true }).click();

    // Control deck is live and the queue is open.
    await page.getByRole('tab', { name: 'Live Deck' }).click();
    await expect(page.getByRole('button', { name: /Call Next Customer/ })).toBeVisible();

    // Sign out clears cached business token and returns to the OTP auth gate.
    await page.getByRole('button', { name: 'Sign Out' }).click();
    await expect(page.getByText('You have been signed out.')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Sign in to your business' })).toBeVisible();

    // The shop is publicly reachable via its slug.
    await page.goto(`/s/${slug}`);
    await expect(page.getByText('Main Counter')).toBeVisible();
    await expect(page.getByText(/Open now/)).toBeVisible();
  });
});
