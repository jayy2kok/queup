import { expect, type Page } from '@playwright/test';

/**
 * Shared UI flows and fixtures for the QueUp E2E suite.
 */

/** Per-run unique suffix; every business/customer uses it so a re-run on a dirty DB still works. */
export function e2eStamp(): string {
  return Date.now().toString(36);
}

/** Deterministic, unique-per-stamp E.164 phone (customer OTP accounts). */
export function phoneFor(stamp: string): string {
  const number = [...stamp].reduce((acc, char) => (acc * 31 + char.charCodeAt(0)) % 100_000, 0);
  return `+1555${String(number).padStart(5, '0')}`;
}

/** The fixed OTP code pinned by the e2e compose overlay (QUEUP_OTP_DEV_CODE). */
export const OTP_CODE = '000000';

/** Owner sign-in through the dashboard auth gate. */
export async function signInBusiness(
  page: Page,
  ownerEmail: string,
  password: string,
): Promise<void> {
  await page.goto('/dashboard');
  await expect(page.getByRole('tab', { name: 'Sign in' })).toBeVisible();
  await page.locator('#login-email').fill(ownerEmail);
  await page.locator('#login-password').fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('tab', { name: 'Queues' })).toBeVisible();
}

/** Customer OTP login: phone -> fixed code -> optional remembered name. */
export async function customerOtpLogin(page: Page, phone: string, name?: string): Promise<void> {
  await page.locator('#phone').fill(phone);
  await page.getByRole('button', { name: 'Send code' }).click();
  await expect(page.locator('#otp-code')).toBeVisible();
  await page.locator('#otp-code').fill(OTP_CODE);
  if (name) {
    await page.locator('#display-name').fill(name);
  }
  await page.getByRole('button', { name: 'Verify & continue' }).click();
}

/** Opens a shop page and one-tap joins its walk-in queue; lands on the live ticket. */
export async function oneTapJoin(page: Page, slug: string): Promise<void> {
  await page.goto(`/s/${slug}`);
  await page.getByRole('button', { name: 'Join queue' }).click();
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
  await page.getByRole('link', { name: 'Join queue' }).click();
  await expect(page).toHaveURL(/\/login\?returnTo=\/s\//);
  await customerOtpLogin(page, phone, name);
}

/** The `Served` stat card's numeric value (its value span precedes the label span). */
export function statCardValue(page: Page, label: string) {
  const statLabel = page.getByText(label, { exact: true });
  return statLabel.locator('xpath=preceding-sibling::span');
}
