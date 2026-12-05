import { expect, test } from '@playwright/test';
import { callNext, seedShopAndQueue, staffAction } from './api';
import { e2eStamp, guestJoinsViaOtp, oneTapJoin, phoneFor } from './helpers';

test.describe('Skipped token re-join (live SSE)', () => {
  test('a skipped customer re-joins in one tap and lands on a fresh token', async ({ page }) => {
    const stamp = e2eStamp();
    const phone = phoneFor(stamp);
    const { shop, queue } = await seedShopAndQueue(stamp);

    // First visit: the guest goes through OTP login, then one-tap joins and keeps
    // the live ticket open so it receives the staff's SSE token events.
    await guestJoinsViaOtp(page, shop.slug, phone, 'Maya Patel');
    await expect(page).toHaveURL(new RegExp(`/s/${shop.slug}$`));
    await expect(page.getByText(/Logged in as Maya Patel/)).toBeVisible();
    await oneTapJoin(page, shop.slug);
    await expect(page.getByText(/person ahead|people ahead|You're next!/)).toBeVisible();
    await expect(page.getByText(/A-00\d/)).toBeVisible();

    // Staff call the token; the customer's open ticket flips to CALLED over SSE.
    const called = await callNext(shop.ownerToken, queue.id);
    await expect(page.getByText("It's your turn!")).toBeVisible();

    // Staff skip it; the ticket offers a one-tap re-join.
    await staffAction(shop.ownerToken, called.id, 'skip');
    await expect(page.getByText('Your token was skipped')).toBeVisible();
    await page.getByRole('button', { name: 'Re-join Queue' }).click();

    // A fresh token — new code, no longer skipped.
    await expect(page).toHaveURL(/\/t\/[0-9a-f-]+/);
    await expect(page.getByText('A-002')).toBeVisible();
    await expect(page.getByText(/A-001/)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Re-join Queue' })).toHaveCount(0);
  });
});
