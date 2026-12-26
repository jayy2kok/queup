import { expect, test, type Page } from '@playwright/test';
import { customerSession, joinQueue, seedShopAndQueue } from './api';
import { e2eStamp, phoneFor } from './helpers';

const EXPECTED_SITE_URL = 'https://jm360.in';
const EXPECTED_MAILTO = 'mailto:queup@jm360.in?subject=QueUp%20Feedback';

async function expectJm360Footer(page: Page): Promise<void> {
  const footer = page.getByRole('contentinfo', { name: 'JM360 company and feedback' });
  await expect(footer).toBeVisible();
  await expect(footer.getByText('Built by')).toBeVisible();
  const brandLink = footer.getByRole('link', { name: /JM360 \(opens in a new tab\)/i });
  await expect(brandLink).toHaveAttribute('href', EXPECTED_SITE_URL);
  await expect(brandLink).toHaveAttribute('target', '_blank');
  await expect(brandLink).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(footer.getByRole('link', { name: 'Send feedback', exact: true })).toHaveAttribute(
    'href',
    EXPECTED_MAILTO,
  );
}

test.describe('JM360 footer branding & feedback', () => {
  test('renders subtle JM360 feedback links on all non-TV pages and omits them on TV boards', async ({
    page,
  }) => {
    const stamp = e2eStamp();
    const { shop, queue } = await seedShopAndQueue(stamp);
    const customerToken = await customerSession(phoneFor(stamp), 'Maya Patel');
    const token = await joinQueue(customerToken, queue.id, 'Maya Patel');

    const nonTvRoutes = [
      '/',
      `/s/${shop.slug}`,
      `/s/${shop.slug}/book`,
      '/login',
      `/t/${token.id}`,
      '/dashboard',
      '/this-route-does-not-exist',
    ];

    await nonTvRoutes.reduce(async (prev, route) => {
      await prev;
      await page.goto(route);
      await expectJm360Footer(page);
    }, Promise.resolve());

    await page.goto(`/tv/${shop.slug}`);
    await expect(page.getByRole('contentinfo', { name: 'JM360 company and feedback' })).toHaveCount(
      0,
    );
  });
});
