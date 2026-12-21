import { expect, test } from '@playwright/test';
import { seedShopAndQueue } from './api';
import { customerOtpLogin, e2eStamp, phoneFor } from './helpers';

/** Pulls the token UUID out of a live-ticket URL like `/t/<uuid>`. */
function tokenIdFromUrl(url: string): string {
  const match = url.match(/\/t\/([0-9a-f-]+)/);
  if (!match) {
    throw new Error(`No token id in URL: ${url}`);
  }
  return match[1];
}

test.describe('Customer queued in multiple businesses', () => {
  test('switching between shops shows the existing ticket, and the directory lists all active tickets', async ({
    page,
  }) => {
    const stamp = e2eStamp();
    const phone = phoneFor(stamp);
    const name = 'Multi Queue Tester';
    const { shop: shopA } = await seedShopAndQueue(`${stamp}a`);
    const { shop: shopB } = await seedShopAndQueue(`${stamp}b`);

    // First-time guest: log in via OTP from Shop A, then join its walk-in queue.
    await page.goto(`/s/${shopA.slug}`);
    await page.getByRole('link', { name: 'Join Queue in 1 Tap' }).click();
    await expect(page).toHaveURL(/\/login\?returnTo=\/s\//);
    await customerOtpLogin(page, phone, name);
    await expect(page).toHaveURL(new RegExp(`/s/${shopA.slug}$`));

    await page.getByRole('button', { name: 'Join Queue in 1 Tap' }).click();
    await expect(page).toHaveURL(/\/t\/[0-9a-f-]+/);
    const tokenAId = tokenIdFromUrl(page.url());
    const tokenACode = (await page.locator('text=/[A-Z]-\\d{3}/').first().textContent()) ?? 'A-???';

    // Join Shop B's walk-in queue (signed in, so the join is a one-tap button).
    await page.goto(`/s/${shopB.slug}`);
    await page.getByRole('button', { name: 'Join Queue in 1 Tap' }).click();
    await expect(page).toHaveURL(/\/t\/[0-9a-f-]+/);
    const tokenBId = tokenIdFromUrl(page.url());

    // Switch back to Shop A: no join CTA; the existing Shop A ticket is shown instead.
    await page.goto(`/s/${shopA.slug}`);
    await expect(page.getByRole('button', { name: 'Join Queue in 1 Tap' })).toHaveCount(0);
    await expect(page.getByText(tokenACode)).toBeVisible();

    const viewTicketA = page.getByRole('link', { name: 'View your ticket' });
    await expect(viewTicketA).toHaveAttribute('href', `/t/${tokenAId}`);
    await viewTicketA.click();
    await expect(page).toHaveURL(new RegExp(`/t/${tokenAId}`));
    await expect(page.getByRole('button', { name: 'Leave Queue' })).toBeVisible();

    // Switch to Shop B: its existing ticket is shown in the same way.
    await page.goto(`/s/${shopB.slug}`);
    await expect(page.getByRole('button', { name: 'Join Queue in 1 Tap' })).toHaveCount(0);
    const viewTicketB = page.getByRole('link', { name: 'View your ticket' });
    await expect(viewTicketB).toHaveAttribute('href', `/t/${tokenBId}`);
    await viewTicketB.click();
    await expect(page).toHaveURL(new RegExp(`/t/${tokenBId}`));

    // Directory: the "Your Active Tickets" section lists both tickets, and each
    // shop card carries a compact active-ticket indicator.
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Your Active Tickets' })).toBeVisible();
    await expect(page.locator(`a[href="/t/${tokenAId}"]`)).toHaveCount(1);
    await expect(page.locator(`a[href="/t/${tokenBId}"]`)).toHaveCount(1);
    await expect(page.getByText('Ticket A-001 • Waiting')).toHaveCount(2);
  });
});
