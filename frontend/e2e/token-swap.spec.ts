import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import {
  customerSession,
  fetchQueueDetail,
  fetchSwapOffers,
  joinQueue,
  seedShopAndQueue,
  type E2EQueueToken,
} from './api';
import { e2eStamp, guestJoinsViaOtp, oneTapJoin, phoneFor } from './helpers';

/**
 * Live Token Position Swap — E2E (plan §13).
 *
 * Hard semantics under test:
 *  - A swap is an atomic exchange of seq_number AND token_code between two WAITING
 *    tokens: the target is promoted to the requester's position and their ticket code
 *    becomes the requester's code; the requester moves back and takes the target's code.
 *  - Privacy is non-negotiable: swap UI shows token codes ONLY — never a peer's name,
 *    phone, or initials.
 *
 * Every test seeds the same shop/queue with two phone-bearing fillers FIRST so the
 * swap pair sits at positions ≥ 3. The seed queue uses notifyAheadCount=2, so tokens at
 * positions 1-2 receive TURN_APPROACHING and are (deliberately) swap-ineligible; the
 * requester/target must be strictly beyond that threshold to be valid partners.
 */

/** The seed queue's approaching-turn threshold; swap participants must be beyond it. */
const POSITIONS_REQUESTER = 3;

type CustomerTicket = { page: Page; tokenId: string };

/**
 * Opens the shop, signs a fresh customer in over OTP, and one-tap joins the queue.
 * Each customer gets an isolated browser context (own cookie + localStorage), exactly
 * like the existing staff/customer specs — so SSE `token.swap` events are per-phone.
 */
async function openLiveTicket(
  browser: Browser,
  slug: string,
  phone: string,
  name: string,
  contextHolders: BrowserContext[],
): Promise<CustomerTicket> {
  const context = await browser.newContext();
  contextHolders.push(context);
  const page = await context.newPage();
  await guestJoinsViaOtp(page, slug, phone, name);
  await expect(page).toHaveURL(new RegExp(`/s/${slug}$`));
  await expect(page.getByText(`Logged in as ${name}`)).toBeVisible();
  await oneTapJoin(page, slug);
  await expect(page).toHaveURL(/\/t\/[0-9a-f-]+/);
  const tokenId = page.url().match(/\/t\/([0-9a-f-]+)/)?.[1];
  if (!tokenId) {
    throw new Error(`Could not extract token id from ${page.url()}`);
  }
  return { page, tokenId };
}

/** Joins a phone-bearing filler customer ahead of the swap pair (deterministic A-00X). */
async function joinFiller(stamp: string, queueId: string, tag: string): Promise<void> {
  const phone = phoneFor(`${stamp}-${tag}`);
  const auth = await customerSession(phone, `Filler ${tag}`);
  await joinQueue(auth, queueId, `Filler ${tag}`);
}

function codeOf(waiting: E2EQueueToken[], tokenId: string): string | undefined {
  return waiting.find((entry) => entry.id === tokenId)?.tokenCode;
}

function seqOf(waiting: E2EQueueToken[], tokenId: string): number | undefined {
  return waiting.find((entry) => entry.id === tokenId)?.seqNumber;
}

/** The two-uppercase-initial holder badge rendered on a customer's own ticket. */
function holderInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

test.describe('Live Token Position Swap', () => {
  test('US-1/2/3: request, offer, accept — positions and token codes exchange atomically', async ({
    browser,
  }) => {
    const stamp = e2eStamp();
    const { shop, queue } = await seedShopAndQueue(stamp);

    // Two fillers hold the swap-ineligible front positions so the pair is eligible.
    await joinFiller(stamp, queue.id, 'f1');
    await joinFiller(stamp, queue.id, 'f2');

    const contexts: BrowserContext[] = [];
    try {
      const requester = await openLiveTicket(
        browser,
        shop.slug,
        phoneFor(`${stamp}-req`),
        'Nina Rao',
        contexts,
      );
      const target = await openLiveTicket(
        browser,
        shop.slug,
        phoneFor(`${stamp}-tgt`),
        'Omar Khan',
        contexts,
      );

      // The requester opens the swap sheet and sees ONLY candidates strictly behind.
      await requester.page.getByRole('button', { name: 'Swap my position' }).click();
      const sheet = requester.page.getByRole('dialog', { name: 'Choose a ticket to swap with' });
      await expect(sheet).toBeVisible();
      await expect(sheet.getByText('A-004', { exact: true })).toBeVisible();
      await Promise.all(
        ['A-001', 'A-002', 'A-003'].map((forbidden) =>
          expect(sheet.getByText(forbidden, { exact: true })).toHaveCount(0),
        ),
      );
      await sheet.getByRole('button', { name: 'Swap with A-004' }).click();

      // Requester: pending panel naming the target by token code only.
      const pending = requester.page.locator('section[aria-label="Pending swap request status"]');
      await expect(pending).toBeVisible();
      await expect(pending.getByText('Waiting on ticket A-004 to decide')).toBeVisible();

      // Target: incoming offer banner naming the requester by token code only.
      const banner = target.page.locator('section[aria-label="Incoming swap offers"]');
      await expect(banner).toBeVisible();
      await expect(banner.getByText('Ticket A-003 wants to swap with you')).toBeVisible();
      await expect(banner.getByText(/Moves you to Position 3/)).toBeVisible();

      // Target accepts; both tickets flip to the exchanged codes.
      await banner.getByRole('button', { name: 'Swap', exact: true }).first().click();
      await expect(
        requester.page.locator('section[aria-label="Swap accepted confirmation"]'),
      ).toBeVisible();
      await expect(
        target.page.locator('section[aria-label="Swap accepted confirmation"]'),
      ).toBeVisible();

      await expect(requester.page.getByText('A-004', { exact: true })).toHaveCount(1);
      await expect(requester.page.getByText(/3 people ahead/)).toBeVisible();
      await expect(target.page.getByText('A-003', { exact: true })).toHaveCount(1);
      await expect(target.page.getByText(/2 people ahead/)).toBeVisible();

      // Data layer: the atomic exchange is visible in the queue's WAITING order.
      const waiting = await fetchQueueDetail(queue.id, shop.ownerToken).then(
        (detail) => detail.waiting,
      );
      expect(codeOf(waiting, requester.tokenId)).toBe('A-004');
      expect(seqOf(waiting, requester.tokenId)).toBe(4);
      expect(codeOf(waiting, target.tokenId)).toBe('A-003');
      expect(seqOf(waiting, target.tokenId)).toBe(3);

      // TV board still renders the next-in-line token (PII-safe) after the swap.
      const tvContext = await browser.newContext();
      contexts.push(tvContext);
      const tvPage = await tvContext.newPage();
      await tvPage.goto(`/tv/${shop.slug}`);
      const tvRows = tvPage.locator('aside[aria-label="Next in line and QR check-in"] ul li');
      await expect(tvPage.getByText('A-001', { exact: true })).toBeVisible();
      await expect(tvRows).toHaveCount(1);
      expect((await tvRows.first().textContent())?.match(/[A-Z]-\d{3}/)?.[0]).toBe('A-001');
    } finally {
      await Promise.allSettled(contexts.map((context) => context.close()));
    }
  });

  test('US-4: target declines — nothing changes and the requester is notified', async ({
    browser,
  }) => {
    const stamp = e2eStamp();
    const { shop, queue } = await seedShopAndQueue(stamp);
    await joinFiller(stamp, queue.id, 'f1');
    await joinFiller(stamp, queue.id, 'f2');

    const contexts: BrowserContext[] = [];
    try {
      const requester = await openLiveTicket(
        browser,
        shop.slug,
        phoneFor(`${stamp}-req`),
        'Nina Rao',
        contexts,
      );
      const target = await openLiveTicket(
        browser,
        shop.slug,
        phoneFor(`${stamp}-tgt`),
        'Omar Khan',
        contexts,
      );

      await requester.page.getByRole('button', { name: 'Swap my position' }).click();
      const sheet = requester.page.getByRole('dialog', { name: 'Choose a ticket to swap with' });
      await expect(sheet).toBeVisible();
      await sheet.getByRole('button', { name: 'Swap with A-004' }).click();

      await expect(
        requester.page.locator('section[aria-label="Pending swap request status"]'),
      ).toBeVisible();

      const banner = target.page.locator('section[aria-label="Incoming swap offers"]');
      await expect(banner).toBeVisible();
      await banner.getByRole('button', { name: 'Decline', exact: true }).first().click();

      // Target keeps their own code and sees the offer-declined confirmation.
      await expect(target.page.locator('section[aria-label="Swap offer declined"]')).toBeVisible();
      await expect(target.page.getByText('A-004', { exact: true })).toHaveCount(1);

      // Requester sees the declined/expired notice with a retry CTA.
      const outcome = requester.page.locator('section[aria-label="Swap request outcome"]');
      await expect(outcome).toBeVisible();
      await expect(outcome.getByText('Swap declined or expired')).toBeVisible();
      await expect(outcome.getByRole('button', { name: 'Swap my position' })).toBeVisible();

      // Neither ticket code moved; the queue order is untouched.
      await expect(requester.page.getByText('A-003', { exact: true })).toHaveCount(1);
      const waiting = await fetchQueueDetail(queue.id, shop.ownerToken).then(
        (detail) => detail.waiting,
      );
      expect(codeOf(waiting, requester.tokenId)).toBe('A-003');
      expect(seqOf(waiting, requester.tokenId)).toBe(POSITIONS_REQUESTER);
      expect(codeOf(waiting, target.tokenId)).toBe('A-004');
      expect(seqOf(waiting, target.tokenId)).toBe(4);
    } finally {
      await Promise.allSettled(contexts.map((context) => context.close()));
    }
  });

  test('US-5: an unanswered request expires at the ~TTL and the queue is unchanged', async ({
    browser,
  }) => {
    test.slow();
    const stamp = e2eStamp();
    const { shop, queue } = await seedShopAndQueue(stamp);
    await joinFiller(stamp, queue.id, 'f1');
    await joinFiller(stamp, queue.id, 'f2');

    const contexts: BrowserContext[] = [];
    try {
      const requester = await openLiveTicket(
        browser,
        shop.slug,
        phoneFor(`${stamp}-req`),
        'Nina Rao',
        contexts,
      );
      const target = await openLiveTicket(
        browser,
        shop.slug,
        phoneFor(`${stamp}-tgt`),
        'Omar Khan',
        contexts,
      );

      await requester.page.getByRole('button', { name: 'Swap my position' }).click();
      const sheet = requester.page.getByRole('dialog', { name: 'Choose a ticket to swap with' });
      await expect(sheet).toBeVisible();
      await sheet.getByRole('button', { name: 'Swap with A-004' }).click();

      const pending = requester.page.locator('section[aria-label="Pending swap request status"]');
      await expect(pending).toBeVisible();
      await expect(pending.getByText(/Request Expires In/)).toBeVisible();

      // Nobody answers — the local countdown hits zero and the panel flips to expired.
      const outcome = requester.page.locator('section[aria-label="Swap request outcome"]');
      await expect(outcome).toBeVisible({ timeout: 20_000 });
      await expect(outcome.getByText('Swap declined or expired')).toBeVisible();

      // Neither ticket changed while the request sat unanswered.
      await expect(requester.page.getByText('A-003', { exact: true })).toHaveCount(1);
      await expect(target.page.getByText('A-004', { exact: true })).toHaveCount(1);

      // Server-side lazy expiry: a reload does not re-surface the stale request as pending.
      await requester.page.reload();
      await expect(
        requester.page.locator('section[aria-label="Pending swap request status"]'),
      ).toHaveCount(0);
      await expect(requester.page.getByText('A-003', { exact: true })).toHaveCount(1);

      const waiting = await fetchQueueDetail(queue.id, shop.ownerToken).then(
        (detail) => detail.waiting,
      );
      expect(codeOf(waiting, requester.tokenId)).toBe('A-003');
      expect(codeOf(waiting, target.tokenId)).toBe('A-004');
    } finally {
      await Promise.allSettled(contexts.map((context) => context.close()));
    }
  });

  test('privacy: token-only swap UI, per-phone SSE isolation, and strictly-behind guard', async ({
    browser,
  }) => {
    const stamp = e2eStamp();
    const { shop, queue } = await seedShopAndQueue(stamp);
    await joinFiller(stamp, queue.id, 'f1');
    await joinFiller(stamp, queue.id, 'f2');

    const contexts: BrowserContext[] = [];
    try {
      const requester = await openLiveTicket(
        browser,
        shop.slug,
        phoneFor(`${stamp}-req`),
        'Nina Rao',
        contexts,
      );
      const target = await openLiveTicket(
        browser,
        shop.slug,
        phoneFor(`${stamp}-tgt`),
        'Omar Khan',
        contexts,
      );
      const third = await openLiveTicket(
        browser,
        shop.slug,
        phoneFor(`${stamp}-3rd`),
        'Priya Shah',
        contexts,
      );

      // Guard: the requester's sheet lists only tokens strictly behind — never
      // themselves or anyone ahead.
      await requester.page.getByRole('button', { name: 'Swap my position' }).click();
      const sheet = requester.page.getByRole('dialog', { name: 'Choose a ticket to swap with' });
      await expect(sheet).toBeVisible();
      await expect(sheet.getByText('A-004', { exact: true })).toBeVisible();
      await expect(sheet.getByText('A-005', { exact: true })).toBeVisible();
      await Promise.all(
        ['A-001', 'A-002', 'A-003'].map((forbidden) =>
          expect(sheet.getByText(forbidden, { exact: true })).toHaveCount(0),
        ),
      );
      await expect(sheet.getByText(/No personal details are shared/)).toBeVisible();

      // Send the offer to the target.
      await sheet.getByRole('button', { name: 'Swap with A-004' }).click();
      const pending = requester.page.locator('section[aria-label="Pending swap request status"]');
      await expect(pending).toBeVisible();
      const banner = target.page.locator('section[aria-label="Incoming swap offers"]');
      await expect(banner).toBeVisible();

      // Privacy: the pending panel and offer banner expose only token codes.
      const pendingText = (await pending.textContent()) ?? '';
      expect(pendingText).toContain('A-004');
      expect(pendingText).not.toContain('Omar');
      expect(pendingText).not.toMatch(new RegExp(`\\b${holderInitials('Omar Khan')}\\b`));
      expect(pendingText).not.toContain('+91');
      expect(pendingText).toContain('No personal details are shared');

      const bannerText = (await banner.textContent()) ?? '';
      expect(bannerText).toContain('A-003');
      expect(bannerText).not.toContain('Nina');
      expect(bannerText).not.toMatch(new RegExp(`\\b${holderInitials('Nina Rao')}\\b`));
      expect(bannerText).not.toContain('+91');
      expect(bannerText).toContain('No personal details are shared');

      // Authz: a third customer in the same queue sees no swap UI and has no offers,
      // confirming `token.swap` is filtered per subscriber phone.
      await expect(third.page.locator('section[aria-label="Incoming swap offers"]')).toHaveCount(0);
      await expect(
        third.page.locator('section[aria-label="Pending swap request status"]'),
      ).toHaveCount(0);
      await expect(third.page.getByText('Ticket A-003 wants to swap with you')).toHaveCount(0);
      const thirdCustomerToken = await customerSession(phoneFor(`${stamp}-3rd`), 'Priya Shah');
      await expect(fetchSwapOffers(third.tokenId, thirdCustomerToken)).resolves.toEqual([]);
    } finally {
      await Promise.allSettled(contexts.map((context) => context.close()));
    }
  });
});
