import { expect, test } from '@playwright/test';
import { callNext, customerSession, joinQueue, seedShopAndQueue } from './api';
import { e2eStamp, phoneFor } from './helpers';

test.describe('TV Display Board', () => {
  test('shows called tokens with masked PII, never the full name', async ({ page }) => {
    const stamp = e2eStamp();
    const { shop, queue } = await seedShopAndQueue(stamp);

    // A customer joins, then staff call their token.
    const customerToken = await customerSession(phoneFor(stamp), 'Maya Patel');
    const token = await joinQueue(customerToken, queue.id, 'Maya Patel');
    await callNext(shop.ownerToken, queue.id);

    await page.goto(`/tv/${shop.slug}`);

    // The board is public-facing: token code + masked initials only.
    await expect(page.getByText(token.tokenCode)).toBeVisible();
    await expect(page.getByText(/M\. P\./)).toBeVisible();
    await expect(page.getByText('Maya Patel')).toHaveCount(0);
  });
});
