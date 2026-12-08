import { expect, type Page } from '@playwright/test';

/**
 * Shared UI flows and fixtures for the QueUp E2E suite.
 */

/** Per-run unique suffix; every business/customer uses it so a re-run on a dirty DB still works. */
export function e2eStamp(): string {
  return Date.now().toString(36);
}

/** Deterministic, unique-per-stamp +91 E.164 phone (customer OTP accounts). */
export function phoneFor(stamp: string): string {
  const number = [...stamp].reduce(
    (acc, char) => (acc * 31 + char.charCodeAt(0)) % 1_000_000_000,
    0,
  );
  return `+919${String(number).padStart(9, '0')}`;
}

/** Deterministic, unique-per-stamp +91 E.164 phone for business owners. */
export function ownerPhoneFor(stamp: string): string {
  const number = [...stamp].reduce(
    (acc, char) => (acc * 31 + char.charCodeAt(0)) % 1_000_000_000,
    7,
  );
  return `+918${String(number).padStart(9, '0')}`;
}

/** The fixed OTP code pinned by the e2e compose overlay (QUEUP_OTP_DEV_CODE). */
export const OTP_CODE = '000000';

/** Owner passwordless OTP sign-in through the dashboard auth gate. */
export async function signInBusiness(page: Page, ownerPhone: string): Promise<void> {
  await page.goto('/dashboard');
  await expect(page.getByRole('tab', { name: 'Sign in' })).toBeVisible();
  await page.locator('#login-phone').fill(ownerPhone);
  await page.getByRole('button', { name: 'Send OTP' }).click();
  await expect(page.locator('#login-otp-code')).toBeVisible();
  await page.locator('#login-otp-code').fill(OTP_CODE);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('tab', { name: 'Live Deck' })).toBeVisible();
}

/** Customer OTP login: phone -> fixed code -> conditional step-2 name capture. */
export async function customerOtpLogin(page: Page, phone: string, name?: string): Promise<void> {
  await page.locator('#phone').fill(phone);
  await page.getByRole('button', { name: 'Send OTP' }).click();
  await expect(page.locator('#otp-code')).toBeVisible();
  await page.locator('#otp-code').fill(OTP_CODE);
  await page.getByRole('button', { name: 'Verify OTP' }).click();
  if (name) {
    await expect(page.locator('#display-name')).toBeVisible();
    await expect(page.locator('#display-name')).toHaveValue('');
    await page.locator('#display-name').fill(name);
    await page.getByRole('button', { name: 'Save & Continue' }).click();
  }
}

/** Opens a shop page and one-tap joins its walk-in queue; lands on the live ticket. */
export async function oneTapJoin(page: Page, slug: string): Promise<void> {
  await page.goto(`/s/${slug}`);
  await page.getByRole('button', { name: 'Join Queue in 1 Tap' }).click();
  await expect(page).toHaveURL(/\/t\/[0-9a-f-]+/);
}

/** Guides a full first-time guest entry: login link -> OTP -> back to the shop. */
export async function guestJoinsViaOtp(
  page: Page,
  slug: string,
  phone: string,
  name: string,
): Promise<void> {
  await page.goto(`/s/${slug}`);
  await page.getByRole('link', { name: 'Join Queue in 1 Tap' }).click();
  await expect(page).toHaveURL(/\/login\?returnTo=\/s\//);
  await customerOtpLogin(page, phone, name);
}

/** The numeric value rendered inside an analytics metric card (value paragraph inside the card article). */
export function statCardValue(page: Page, label: string) {
  return page.locator('article').filter({ hasText: label }).locator('p');
}
