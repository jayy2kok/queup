import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { seedShopAndQueue } from './api';
import { customerOtpLogin, e2eStamp, phoneFor } from './helpers';

/** Shop coordinates: a café at 40.7128, -74.006 with a 500 m radius. */
const SHOP_LAT = 40.7128;
const SHOP_LNG = -74.006;
const RADIUS_M = 500;
/** London, ~5,500 km away — outside the fence. */
const LONDON = { latitude: 51.5074, longitude: -0.1278 };
/** Ten metres from the counter — inside the fence. */
const IN_SITE = { latitude: 40.71281, longitude: -74.006 };

async function geoLogin(page: Page, phone: string): Promise<void> {
  // Already on /login?returnTo=/s/... (the shop's Join link sent us here); a fresh
  // goto would drop the returnTo, so just work through the OTP form in place.
  await customerOtpLogin(page, phone, 'Ravi Kumar');
}

async function tryJoin(context: BrowserContext, slug: string, phone: string): Promise<Page> {
  const page = await context.newPage();
  await page.goto(`/s/${slug}`);
  await page.getByRole('link', { name: 'Join Queue in 1 Tap' }).click();
  await expect(page).toHaveURL(/\/login\?returnTo=\/s\//);
  await geoLogin(page, phone);
  await expect(page).toHaveURL(new RegExp(`/s/${slug}$`));
  await expect(page.getByText(/Logged in as Ravi Kumar/)).toBeVisible();
  await page.getByRole('button', { name: 'Join Queue in 1 Tap' }).click();
  return page;
}

test.describe('Geo-fence enforcement', () => {
  test('blocks a join from outside the radius and allows one from inside', async ({ browser }) => {
    const stamp = e2eStamp();
    const { shop } = await seedShopAndQueue(stamp, {
      lat: SHOP_LAT,
      lng: SHOP_LNG,
      geofenceRadiusM: RADIUS_M,
    });

    const outsideContext = await browser.newContext({
      geolocation: LONDON,
      permissions: ['geolocation'],
    });
    const outsidePage = await tryJoin(outsideContext, shop.slug, phoneFor(`${stamp}-far`));
    await expect(outsidePage.getByText("You are outside the shop's location area")).toBeVisible();
    await expect(outsidePage.getByText(/A-00\d/)).toHaveCount(0);
    await expect(outsidePage).toHaveURL(new RegExp(`/s/${shop.slug}$`));

    const insideContext = await browser.newContext({
      geolocation: IN_SITE,
      permissions: ['geolocation'],
    });
    const insidePage = await tryJoin(insideContext, shop.slug, phoneFor(`${stamp}-near`));
    await expect(insidePage).toHaveURL(/\/t\/[0-9a-f-]+/);
    await expect(insidePage.getByText(/A-00\d/)).toBeVisible();

    await outsideContext.close();
    await insideContext.close();
  });
});
